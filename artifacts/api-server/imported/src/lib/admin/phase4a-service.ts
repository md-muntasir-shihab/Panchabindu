// src/lib/admin/phase4a-service.ts
// Server-Side Admin ERP Service (Phase 4A):
//   - Module P: Strict Username + Password + TOTP 2FA Authentication, 5-Attempt Lockout, & First-Login Gate
//   - Roles & Permissions: 4 Core Roles + Custom Roles + Field-Level Hiding + Cross-Vendor 404 Isolation
//   - Module M: Today Operational Command Screen & Customer Phone Fraud/History Lookup
//   - Module A & N: Smart Order Entry + Orders Grid One-Click & Bulk Action System + Immutable Audit Log

import crypto from 'node:crypto';
import path from 'node:path';
import { readLocalJsonStore, writeLocalJsonStore } from '../db/local-json-store';
import { hasDurableRuntimeContext } from '../db/runtime-persistence';
import { reconcileOrderReservationRecords, executeOrderStateTransition } from '../inventory/phase3-inventory-order-engine';
import type {
  CourierProvider,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '../../types/database.types';
import type {
  BdPostServiceType,
  CourierReadinessDTO,
  CustomerDefaultProfileRecord,
  NextBestActionCode,
  OrderGridRowDTO,
  PathaoItemType,
  Poisha,
} from '../../types/domain';
import {
  APPROVED_SYSTEM_ROLES,
  DEFAULT_ROLE_MODULE_PERMISSIONS,
  assertVendorOwnershipOr404,
  hasModulePermission,
  isFirstLoginGateCleared,
  sanitizeRecordForRole,
  type ActorSecurityContext,
  type ModulePermissionRule,
  type PermissionModuleKey,
  type SystemRoleSlug,
} from '../../types/permissions';
import {
  createStorefrontOrder,
  findDuplicateBkashTrxId,
  findDuplicateCourierIdentifier,
  getCustomerDefaultProfileByPhone,
  readErpState,
  correctPendingManualBkashAmount,
  reviewManualBkashSubmission,
  submitManualBkashPayment,
  writeErpState,
  type InternalOrderLineRecord,
  type InternalProductRecord,
} from '../db/repository';
import { resolveGeoCourierDefaults } from '../geo/bd-courier-geo';
import {
  getDivisionForDistrict,
  resolveDirectoryDefaultsForGeo,
} from '../geo/bd-address-directory';
import {
  buildOrderItemSummary,
  computeOrderWeightGrams,
  evaluateOrderCourierReadiness,
} from '../courier/bulk-csv-exporter';
import {
  buildTotpSetupUri,
  decryptSecretAtRest,
  deriveSeededUserTotpSecret,
  encryptSecretAtRest,
  generateRecoveryBackupCodes,
  generateTotpCode,
  generateUniqueTotpSecret,
  hashPassword,
  isAuthBypassEnabled,
  revokeAllUserSessions,
  verifyPassword,
  verifyTotpWithReplayGuard,
} from '../security/crypto-session';
import {
  getDistrictById,
  getUpazilaById,
} from '../geo/bd-geocode';
import {
  calculateAutoNetProfit,
} from '../money';
import { normalizeEmail, normalizePhone } from '../identity/contact';
import {
  calculateOrderRiskScore,
  cleanCourierIdentifier,
  evaluateAddressQuality,
  normalizeBdPhone,
  normalizeDigits,
  normalizeTrxId,
  type CreateOrderInput,
} from '../validators';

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
  targetType: 'order' | 'user' | 'role' | 'product' | 'system';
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
}

interface AdminPersistentStore {
  users: AdminUserAccount[];
  roles: RoleDefinitionRecord[];
  auditLogs: ImmutableAuditLogRecord[];
  orderMeta: Record<string, OrderCallAndNoteMeta>;
  blacklistedPhones: Record<string, string>; // phone -> reasonBn
}

const ADMIN_DATA_DIR = path.join(process.cwd(), '.data');
const ADMIN_DATA_FILE = path.join(ADMIN_DATA_DIR, 'erp-admin-store.json');

function isLocalSandboxTwoFactorDisabled(): boolean {
  return process.env.NODE_ENV !== 'production' &&
    process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH === '1' &&
    process.env.PANCHABINDU_SANDBOX_DISABLE_2FA === '1';
}

function requireTwoFactorByDefault(): boolean {
  return process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT === '1' &&
    !isLocalSandboxTwoFactorDisabled();
}

const ALL_MODULES: PermissionModuleKey[] = [
  'today_screen',
  'orders',
  'print_engine',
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

function buildDefaultRolePermissions(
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
      if (!Array.isArray(parsed.users) || !Array.isArray(parsed.roles) ||
          !Array.isArray(parsed.auditLogs) || !parsed.orderMeta || !parsed.blacklistedPhones) {
        throw new Error('Invalid admin identity registry.');
      }
      const rawUsers = parsed.users;
      let migratedSecrets = false;
      const localTwoFactorDisabled = isLocalSandboxTwoFactorDisabled();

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

        let totpSecretEncrypted =
          typeof u.totpSecretEncrypted === 'string' &&
          u.totpSecretEncrypted.startsWith('enc:v1:')
            ? u.totpSecretEncrypted
            : '';
        if (!totpSecretEncrypted) {
          if (process.env.NODE_ENV !== 'test') throw new Error('Missing TOTP secret cannot be auto-generated for an existing account.');
          const uniqueBase32 = deriveSeededUserTotpSecret(u.userId);
          totpSecretEncrypted = encryptSecretAtRest(uniqueBase32);
          migratedSecrets = true;
        }

        if ('passwordPlainDemo' in legacy || 'totpSecretDemo' in legacy) {
          migratedSecrets = true;
        }

        const bypassGate =
          isAuthBypassEnabled() &&
          (u.userId === 'usr-super-admin' || u.userId === 'usr-vendor-001');
        // Preserve explicitly enabled 2FA enrollments; only bypass unconfigured login gates during local auth bypass.
        const require2fa = bypassGate
          ? Boolean(u.require2fa && u.totpEnrolled)
          : (u.require2fa ?? requireTwoFactorByDefault());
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
          totpEnrolled: bypassGate ? true : Boolean(u.totpEnrolled),
          require2fa,
          totpSecretEncrypted,
          pendingTotpSecretEncrypted: u.pendingTotpSecretEncrypted ?? null,
          pendingTotpExpiresAt: u.pendingTotpExpiresAt ?? null,
          lastUsedTotpStep: u.lastUsedTotpStep ?? null,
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

      const roles = localTwoFactorDisabled
        ? parsed.roles.map((role) => {
            if (!role.require2fa) return role;
            migratedSecrets = true;
            return { ...role, require2fa: false };
          })
        : parsed.roles;

      const store: AdminPersistentStore = {
        users: sanitizedUsers,
        roles,
        auditLogs: parsed.auditLogs,
        orderMeta: parsed.orderMeta,
        blacklistedPhones: parsed.blacklistedPhones,
      };

      if (migratedSecrets) {
        writeAdminStore(store);
      }
      return store;
    }
  } catch {
    throw new Error('Admin identity store is unavailable.');
  }

  const initial = getInitialAdminStore();
  writeAdminStore(initial);
  return initial;
}

export function writeAdminStore(store: AdminPersistentStore): void {
  writeLocalJsonStore(ADMIN_DATA_FILE, store);
}

function sanitizeUserAccount(u: AdminUserAccount): SanitizedAdminUserDTO {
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
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  };
  // Append-only: unshift for newest-first display, never mutate or delete existing items
  store.auditLogs.unshift(record);
  return record;
}

export function deriveNextBestAction(
  order: OrderGridRowDTO,
  manualBkashSubmissions?: Array<{ orderNo: string; status: string }>
): NextBestActionCode {
  if (order.status === 'cancelled' || order.status === 'returned') {
    return 'COMPLETED';
  }
  if (order.status === 'return_initiated') {
    return 'PROCESS_PENDING_RETURN';
  }
  if (order.addressQualityScore < 70) {
    return 'FIX_ADDRESS';
  }
  const submissions =
    manualBkashSubmissions ?? readErpState().manualBkashSubmissions ?? [];
  const orderNoUpper = (order.orderNo ?? '').trim().toUpperCase();
  const orderSubs = orderNoUpper
    ? submissions.filter((s) => s.orderNo.trim().toUpperCase() === orderNoUpper)
    : [];
  const hasPendingBkashClaim =
    orderSubs.some(
      (s) => s.status === 'pending_verification' || s.status === 'under_review'
    ) ||
    (orderSubs.length === 0 &&
      order.paymentMethod === 'bkash_manual' &&
      Boolean(order.manualPaymentTrxId) &&
      order.paymentStatus === 'unpaid');
  if (hasPendingBkashClaim) {
    return 'VERIFY_BKASH_TRX';
  }
  if (order.isAdvanceMandatory && order.advancePaidPoisha <= 0) {
    return 'COLLECT_MANDATORY_ADVANCE';
  }
  if (order.status === 'pending_confirmation') {
    return 'CALL_TO_CONFIRM';
  }
  if (order.status === 'confirmed') {
    return 'READY_TO_PACK';
  }
  if (order.status === 'packed') {
    return order.trackingCode ? 'HANDOVER_TO_COURIER' : 'READY_TO_BOOK_COURIER';
  }
  if (order.status === 'shipped' || order.status === 'out_for_delivery') {
    return 'AWAITING_COD_REMITTANCE';
  }
  if (
    order.status === 'delivered' &&
    order.paymentStatus !== 'paid_verified' &&
    order.paymentStatus !== 'remitted'
  ) {
    return 'AWAITING_COD_REMITTANCE';
  }
  return 'COMPLETED';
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
  const base32 = user
    ? decryptSecretAtRest(user.totpSecretEncrypted)
    : deriveSeededUserTotpSecret(userIdOrUsername);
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
  const base32 = decryptSecretAtRest(user.totpSecretEncrypted);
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

/**
 * Module P: Strict Username + Password + RFC 6238 TOTP 2FA Login with 5-attempt 30-min lockout.
 */
export function authenticateAdminUser(input: {
  username: string;
  password: string;
  totpCode?: string;
  enforceTotpReplayGuard?: boolean;
  timestampMs?: number;
}): {
  success: boolean;
  requiresFirstLoginGate?: boolean;
  errorBn?: string;
  user?: SanitizedAdminUserDTO;
  totpSetupUri?: string;
} {
  const store = readAdminStore();
  const cleanUsername = input.username.trim().toLowerCase();
  const user = store.users.find((u) => u.username.toLowerCase() === cleanUsername);

  if (!user || !user.isActive) {
    return {
      success: false,
      errorBn: 'ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।',
    };
  }

  if (user.temporaryPasswordExpiresAt && Date.parse(user.temporaryPasswordExpiresAt) <= Date.now()) {
    return { success: false, errorBn: 'টেম্পোরারি পাসওয়ার্ডের মেয়াদ শেষ। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।' };
  }

  // Check 30-minute lockout
  if (user.lockedUntilIso) {
    const lockedUntilMs = new Date(user.lockedUntilIso).getTime();
    if (Date.now() < lockedUntilMs) {
      const remainingMins = Math.ceil((lockedUntilMs - Date.now()) / 60000);
      return {
        success: false,
        errorBn: `পরপর ৫ বার ভুল চেষ্টার কারণে অ্যাকাউন্টটি সাময়িকভাবে লক করা হয়েছে। ${remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
      };
    }
    user.lockedUntilIso = null;
    user.failedLoginAttempts = 0;
  }

  if (!verifyPassword(input.password, user.passwordHash)) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= 5) {
      user.lockedUntilIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      appendImmutableAuditLog(store, {
        actorUserId: user.userId,
        actorUsername: user.username,
        actorRole: user.roleSlug,
        actionCode: 'AUTH_ACCOUNT_LOCKED_5_ATTEMPTS',
        targetType: 'user',
        targetId: user.userId,
        summaryBn: `${user.username} পরপর ৫ বার ভুল পাসওয়ার্ড দেওয়ায় ৩০ মিনিটের জন্য লক হয়েছে।`,
        metadata: { attempts: user.failedLoginAttempts },
      });
    }
    writeAdminStore(store);
    return {
      success: false,
      errorBn: `পাসওয়ার্ড সঠিক নয় (ব্যর্থ চেষ্টা: ${user.failedLoginAttempts}/৫)।`,
    };
  }

  const base32Secret = decryptSecretAtRest(user.totpSecretEncrypted);

  const require2fa = user.require2fa;

  // Change temporary passwords at first login; enroll TOTP only when required.
  if (user.mustChangePassword || (user.require2fa && !user.totpEnrolled)) {
    user.failedLoginAttempts = 0;
    writeAdminStore(store);
    return {
      success: true,
      requiresFirstLoginGate: true,
      user: sanitizeUserAccount(user),
      totpSetupUri: !require2fa || user.totpEnrolled
        ? undefined
        : buildTotpSetupUri(user.username, base32Secret),
    };
  }

  // Verify RFC 6238 TOTP 2FA if enrolled & required
  if (require2fa && user.totpEnrolled) {
    const totpCheck = verifyTotpWithReplayGuard({
      base32Secret,
      token: input.totpCode ?? '',
      lastUsedStep: input.enforceTotpReplayGuard === false ? null : user.lastUsedTotpStep,
      backupCodeHashes: user.backupCodeHashes,
      timestampMs: input.timestampMs,
    });
    if (!totpCheck.valid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= 5) user.lockedUntilIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      writeAdminStore(store);
      return {
        success: false,
        errorBn:
          totpCheck.reasonBn ??
          'সঠিক ৬ সংখ্যার Google Authenticator TOTP কোড দিন।',
      };
    }
    if (totpCheck.usedBackupCodeHash && user.backupCodeHashes) {
      user.backupCodeHashes = user.backupCodeHashes.filter(
        (h) => h !== totpCheck.usedBackupCodeHash
      );
    } else if (totpCheck.matchedStep !== undefined) {
      user.lastUsedTotpStep = totpCheck.matchedStep;
    }
  }

  user.failedLoginAttempts = 0;
  user.lockedUntilIso = null;
  user.lastLoginAt = new Date().toISOString();

  appendImmutableAuditLog(store, {
    actorUserId: user.userId,
    actorUsername: user.username,
    actorRole: user.roleSlug,
    actionCode: 'AUTH_LOGIN_SUCCESS',
    targetType: 'user',
    targetId: user.userId,
    summaryBn: `${user.username} (${user.roleSlug}) সফলভাবে লগইন করেছেন।`,
    metadata: {},
  });

  writeAdminStore(store);
  return {
    success: true,
    requiresFirstLoginGate: false,
    user: sanitizeUserAccount(user),
  };
}

/**
 * Completes First-Login Gate (rotates temporary password & enrolls 6-digit RFC 6238 TOTP 2FA).
 */
export function completeFirstLoginGate(input: {
  userId: string;
  currentPassword: string;
  newPassword?: string;
  totpCode: string;
  timestampMs?: number;
}): {
  success: boolean;
  errorBn?: string;
  user?: SanitizedAdminUserDTO;
  recoveryBackupCodes?: string[];
} {
  const store = readAdminStore();
  const user = store.users.find((u) => u.userId === input.userId);
  const require2fa = Boolean(user?.require2fa);
  if (!user || !user.isActive ||
      (!user.mustChangePassword && (!require2fa || user.totpEnrolled)) ||
      (user.lockedUntilIso && Date.parse(user.lockedUntilIso) > Date.now()) ||
      (user.temporaryPasswordExpiresAt && Date.parse(user.temporaryPasswordExpiresAt) <= Date.now())) {
    return { success: false, errorBn: 'ইউজার খুঁজে পাওয়া যায়নি।' };
  }

  if (!verifyPassword(input.currentPassword, user.passwordHash)) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= 5) user.lockedUntilIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    writeAdminStore(store);
    return { success: false, errorBn: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
  }

  const suppliedNewPassword = input.newPassword ?? '';
  const mustRotatePassword = user.mustChangePassword || suppliedNewPassword.length > 0;
  if (
    mustRotatePassword &&
    (suppliedNewPassword.trim().length < 8 ||
      suppliedNewPassword === input.currentPassword)
  ) {
    return {
      success: false,
      errorBn:
        'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে এবং আগের পাসওয়ার্ডের সমান হতে পারবে না।',
    };
  }

  const base32Secret = require2fa ? decryptSecretAtRest(user.totpSecretEncrypted) : null;
  const totpCheck = require2fa
    ? verifyTotpWithReplayGuard({
        base32Secret: base32Secret!,
        token: input.totpCode,
        lastUsedStep: user.lastUsedTotpStep,
        backupCodeHashes: user.backupCodeHashes,
        timestampMs: input.timestampMs,
      })
    : null;

  if (totpCheck && !totpCheck.valid) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= 5) user.lockedUntilIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    writeAdminStore(store);
    return {
      success: false,
      errorBn:
        totpCheck.reasonBn ??
        '৬ সংখ্যার TOTP যাচাই কোড সঠিক নয়। অথেনটিকেটর অ্যাপে প্রদর্শিত বর্তমান কোডটি দিন।',
    };
  }

  const backupGen = require2fa ? generateRecoveryBackupCodes(6) : null;
  if (mustRotatePassword && suppliedNewPassword) {
    user.passwordHash = hashPassword(suppliedNewPassword);
  }
  user.temporaryPasswordExpiresAt = null;
  user.mustChangePassword = false;
  if (require2fa && totpCheck && backupGen) {
    user.totpEnrolled = true;
    user.lastUsedTotpStep = totpCheck.matchedStep ?? null;
    user.backupCodeHashes = backupGen.codeHashes;
  }
  user.lastLoginAt = new Date().toISOString();

  // Revoke any old sessions on password rotation / 2FA enrollment
  revokeAllUserSessions(user.userId);

  appendImmutableAuditLog(store, {
    actorUserId: user.userId,
    actorUsername: user.username,
    actorRole: user.roleSlug,
    actionCode: 'FIRST_LOGIN_GATE_COMPLETED',
    targetType: 'user',
    targetId: user.userId,
    summaryBn: require2fa
      ? mustRotatePassword
        ? `${user.username} প্রথম লগইনে পাসওয়ার্ড পরিবর্তন ও TOTP 2FA এনরোলমেন্ট সম্পন্ন করেছেন।`
        : `${user.username} প্রথম লগইনে TOTP 2FA এনরোলমেন্ট সম্পন্ন করেছেন।`
      : `${user.username} প্রথম লগইনে পাসওয়ার্ড পরিবর্তন করেছেন; 2FA বন্ধ রয়েছে।`,
    metadata: { totpEnrolled: Boolean(require2fa), passwordRotated: mustRotatePassword },
  });

  writeAdminStore(store);
  return {
    success: true,
    user: sanitizeUserAccount(user),
    recoveryBackupCodes: backupGen?.plainCodes,
  };
}

export function getActorSecurityContext(
  userId: string
): ActorSecurityContext | null {
  const store = readAdminStore();
  const user = store.users.find((u) => u.userId === userId && u.isActive);
  if (!user) return null;
  const role = store.roles.find((r) => r.roleSlug === user.roleSlug);

  return {
    userId: user.userId,
    username: user.username,
    roleSlug: user.roleSlug,
    vendorId: user.vendorId,
    mustChangePassword: user.mustChangePassword,
    totpEnrolled: user.totpEnrolled,
    require2fa: user.require2fa,
    maxDiscountBp: user.maxDiscountBp,
    maskCustomerPiiForVendor: user.maskCustomerPiiForVendor,
    customOverrides: role?.permissions,
  };
}

/**
 * Returns a role-filtered and field-sanitized Order DTO for the Admin Grid.
 * Cross-vendor access throws 404.
 */
export function getSanitizedOrdersForActor(
  ctx: ActorSecurityContext
): Array<
  Partial<OrderGridRowDTO> & {
    callAttempts: number;
    callStatus?: ConfirmationCallStatus;
    callStatusNote?: string;
    internalStaffNote?: string;
    items?: Array<{
      productId: string;
      variantId: string;
      productNameBn: string;
      variantTitleBn: string;
      publicSku: string;
      quantity: number;
      unitSalePricePoisha: Poisha;
      lineSubtotalPoisha: Poisha;
    }>;
  }
> {
  const erpState = readErpState();
  const adminStore = readAdminStore();

  const filteredOrders = erpState.orders.filter((ord) => {
    if (ctx.roleSlug === 'vendor') {
      const orderLinesForOrder = erpState.orderLines.filter(
        (l) => l.orderId === ord.id
      );
      return orderLinesForOrder.some((l) => l.vendorId === ctx.vendorId);
    }
    return true;
  });

  return filteredOrders.map((ord) => {
    const meta = adminStore.orderMeta[ord.orderNo] ?? {
      orderNo: ord.orderNo,
      callAttempts: 0,
      lastCalledAt: null,
      callStatus: 'pending' as ConfirmationCallStatus,
      callStatusNote: '',
      internalStaffNote: '',
      addressOverrideReason: null,
    };

    const rawLines = erpState.orderLines.filter((l) => l.orderId === ord.id);
    const orderItems = rawLines.map((l) => ({
      productId: l.productId,
      variantId: l.variantId,
      productNameBn: l.productNameBn,
      variantTitleBn: l.variantTitleBn,
      publicSku: l.publicSku,
      quantity: l.quantity,
      unitSalePricePoisha: l.snapUnitSalePricePoisha,
      lineSubtotalPoisha: l.lineSubtotalPoisha,
    }));

    const computedNextAction = deriveNextBestAction(
      ord,
      erpState.manualBkashSubmissions
    );

    const dirGeo = resolveDirectoryDefaultsForGeo({
      districtId: ord.districtId,
      upazilaId: ord.upazilaId,
      existingPostCode: ord.postCode,
      existingArea: ord.recipientArea,
      existingPostOffice: ord.postOffice,
    });
    const divisionInfo = getDivisionForDistrict(ord.districtId);
    const resolvedGeo = resolveGeoCourierDefaults({
      districtId: ord.districtId,
      upazilaId: ord.upazilaId,
      streetAddress: ord.streetAddress,
      landmark: ord.landmark,
      existingPostCode: ord.postCode || dirGeo.postCode,
      existingCity: ord.recipientCity,
      existingZone: ord.recipientZone,
      existingArea: ord.recipientArea || dirGeo.area,
    });
    const weightGrams = computeOrderWeightGrams(
      ord,
      rawLines,
      erpState.products
    );
    const itemSummary = buildOrderItemSummary(ord, rawLines);
    const postCode = ord.postCode?.trim() || dirGeo.postCode || resolvedGeo.postCode;
    const postOffice = ord.postOffice?.trim() || dirGeo.postOffice;
    const recipientCity =
      ord.recipientCity?.trim() || resolvedGeo.recipientCity;
    const recipientZone =
      ord.recipientZone?.trim() || resolvedGeo.recipientZone;
    const recipientArea =
      ord.recipientArea?.trim() || dirGeo.area || resolvedGeo.recipientArea;
    const pathaoItemType: PathaoItemType =
      ord.pathaoItemType ||
      erpState.siteSettings.pathaoDefaultItemType ||
      'parcel';
    const pathaoStoreName =
      ord.pathaoStoreName?.trim() ||
      erpState.siteSettings.pathaoDefaultStoreName ||
      'Panchabindu Store';
    const specialInstruction =
      ord.specialInstruction?.trim() ||
      ord.customerNote?.trim() ||
      '';
    const bdPostServiceType: BdPostServiceType =
      ord.bdPostServiceType ||
      erpState.siteSettings.defaultBdPostServiceType ||
      (ord.codCollectablePoisha > 0 ? 'VPP_PARCEL' : 'REGISTERED_PARCEL');
    const bdPostDeclaredValuePoisha =
      ord.bdPostDeclaredValuePoisha ?? ord.subtotalPoisha;

    const hydratedOrder: OrderGridRowDTO = {
      ...ord,
      divisionId: ord.divisionId ?? divisionInfo?.id ?? dirGeo.divisionId,
      divisionNameBn: ord.divisionNameBn ?? divisionInfo?.name_bn,
      divisionNameEn: ord.divisionNameEn ?? divisionInfo?.name_en,
      postCode,
      postOffice,
      recipientCity,
      recipientZone,
      recipientArea,
      pathaoItemType,
      pathaoStoreName,
      totalWeightGrams: weightGrams,
      itemDescSummary: itemSummary.desc,
      specialInstruction,
      bdPostServiceType,
      bdPostDeclaredValuePoisha,
    };

    const courierReadiness: CourierReadinessDTO | undefined =
      ctx.roleSlug === 'vendor'
        ? undefined
        : evaluateOrderCourierReadiness({
            order: hydratedOrder,
            orderLines: rawLines,
            products: erpState.products,
            siteSettings: erpState.siteSettings,
          });

    const enriched: Record<string, unknown> = {
      ...hydratedOrder,
      pathaoStoreName: ctx.roleSlug === 'vendor' ? undefined : pathaoStoreName,
      courierReadiness,
      nextBestAction: computedNextAction,
      callAttempts: meta.callAttempts,
      callStatus: meta.callStatus ?? 'pending',
      callStatusNote: meta.callStatusNote ?? '',
      internalStaffNote: meta.internalStaffNote,
      items: orderItems,
    };

    const sanitized = sanitizeRecordForRole(enriched, ctx.roleSlug, {
      maskVendorCustomerPii: ctx.maskCustomerPiiForVendor,
    });

    return sanitized as Partial<OrderGridRowDTO> & {
      callAttempts: number;
      callStatus?: ConfirmationCallStatus;
      callStatusNote?: string;
      internalStaffNote?: string;
      items?: Array<{
        productId: string;
        variantId: string;
        productNameBn: string;
        variantTitleBn: string;
        publicSku: string;
        quantity: number;
        unitSalePricePoisha: Poisha;
        lineSubtotalPoisha: Poisha;
      }>;
    };
  });
}

/**
 * Verifies single order access by orderNo for Actor.
 * Throws 404 on cross-vendor access!
 */
export function getSingleOrderForActorOr404(
  ctx: ActorSecurityContext,
  orderNo: string
): Partial<OrderGridRowDTO> {
  const erpState = readErpState();
  const ord = erpState.orders.find(
    (o) => o.orderNo.toUpperCase() === orderNo.trim().toUpperCase()
  );
  if (!ord) {
    const err = new Error('Order not found');
    (err as Error & { statusCode?: number }).statusCode = 404;
    throw err;
  }

  if (ctx.roleSlug === 'vendor') {
    const lines = erpState.orderLines.filter((l) => l.orderId === ord.id);
    const matchingLine = lines.find((l) => l.vendorId === ctx.vendorId);
    if (!matchingLine) {
      assertVendorOwnershipOr404(ctx, 'other-vendor-id');
    }
  }

  return sanitizeRecordForRole(
    ord as unknown as Record<string, unknown>,
    ctx.roleSlug,
    { maskVendorCustomerPii: ctx.maskCustomerPiiForVendor }
  ) as Partial<OrderGridRowDTO>;
}

/**
 * Returns full Phase 4A Workspace Snapshot for an authenticated & 2FA-cleared user.
 */
export function getAdminWorkspaceSnapshot(userId: string): {
  authorized: boolean;
  requiresFirstLoginGate?: boolean;
  errorBn?: string;
  currentUser?: SanitizedAdminUserDTO;
  activeRole?: RoleDefinitionRecord;
  orders?: Array<
    Partial<OrderGridRowDTO> & {
      callAttempts: number;
      callStatus?: ConfirmationCallStatus;
      callStatusNote?: string;
      internalStaffNote?: string;
      items?: Array<{
        productId: string;
        variantId: string;
        productNameBn: string;
        variantTitleBn: string;
        publicSku: string;
        quantity: number;
        unitSalePricePoisha: Poisha;
        lineSubtotalPoisha: Poisha;
      }>;
    }
  >;
  products?: Array<Partial<InternalProductRecord>>;
  users?: SanitizedAdminUserDTO[];
  roles?: RoleDefinitionRecord[];
  auditLogs?: ImmutableAuditLogRecord[];
  todayQueues?: {
    callToConfirmCount: number;
    fixAddressCount: number;
    verifyBkashCount: number;
    readyToPackCount: number;
    readyToBookCourierCount: number;
    awaitingCodRemittanceCount: number;
    lowStockVariantsCount: number;
    missingCourierInfoCount?: number;
  };
} {
  const adminStore = readAdminStore();
  const user = adminStore.users.find((u) => u.userId === userId && u.isActive);
  if (!user) {
    return { authorized: false, errorBn: 'লগইন সেশন পাওয়া যায়নি।' };
  }

  const ctx = getActorSecurityContext(userId)!;
  if (!isFirstLoginGateCleared(ctx)) {
    return {
      authorized: false,
      requiresFirstLoginGate: true,
      currentUser: sanitizeUserAccount(user),
      errorBn: 'প্রথম লগইন পাসওয়ার্ড পরিবর্তন ও TOTP 2FA সম্পন্ন করা বাধ্যতামূলক।',
    };
  }

  const erpState = readErpState();
  const activeRole =
    adminStore.roles.find((r) => r.roleSlug === user.roleSlug) ??
    adminStore.roles[0]!;

  const sanitizedOrders = getSanitizedOrdersForActor(ctx);

  const visibleProducts = erpState.products
    .filter((p) => (ctx.roleSlug === 'vendor' ? p.vendorId === ctx.vendorId : true))
    .map((p) => {
      const sanitizedProd = sanitizeRecordForRole(
        p as unknown as Record<string, unknown>,
        ctx.roleSlug
      ) as Partial<InternalProductRecord>;
      if (sanitizedProd.variants) {
        sanitizedProd.variants = sanitizedProd.variants.map(
          (v) =>
            sanitizeRecordForRole(
              v as unknown as Record<string, unknown>,
              ctx.roleSlug
            ) as unknown as InternalProductRecord['variants'][number]
        );
      }
      return sanitizedProd;
    });

  let lowStockVariantsCount = 0;
  for (const prod of visibleProducts) {
    for (const v of prod.variants ?? []) {
      if (v.stockAvailable <= (prod.lowStockThreshold ?? 5)) {
        lowStockVariantsCount += 1;
      }
    }
  }

  const todayQueues = {
    callToConfirmCount: sanitizedOrders.filter(
      (o) => o.nextBestAction === 'CALL_TO_CONFIRM'
    ).length,
    fixAddressCount: sanitizedOrders.filter(
      (o) => o.nextBestAction === 'FIX_ADDRESS'
    ).length,
    verifyBkashCount: sanitizedOrders.filter(
      (o) => o.nextBestAction === 'VERIFY_BKASH_TRX'
    ).length,
    readyToPackCount: sanitizedOrders.filter(
      (o) => o.nextBestAction === 'READY_TO_PACK'
    ).length,
    readyToBookCourierCount: sanitizedOrders.filter(
      (o) => o.nextBestAction === 'READY_TO_BOOK_COURIER'
    ).length,
    awaitingCodRemittanceCount: sanitizedOrders.filter(
      (o) => o.nextBestAction === 'AWAITING_COD_REMITTANCE'
    ).length,
    lowStockVariantsCount,
    missingCourierInfoCount: sanitizedOrders.filter(
      (o) =>
        o.status !== 'cancelled' &&
        o.status !== 'delivered' &&
        o.status !== 'returned' &&
        o.courierReadiness &&
        !o.courierReadiness.isReady
    ).length,
  };

  return {
    authorized: true,
    currentUser: sanitizeUserAccount(user),
    activeRole,
    orders: sanitizedOrders,
    products: visibleProducts,
    users:
      ctx.roleSlug === 'super_admin'
        ? adminStore.users.map(sanitizeUserAccount)
        : [sanitizeUserAccount(user)],
    roles: adminStore.roles,
    auditLogs:
      ctx.roleSlug === 'super_admin'
        ? adminStore.auditLogs.slice(0, 100)
        : [],
    todayQueues,
  };
}

/**
 * Module A & H: Customer Phone Fraud/History & 24h Duplicate Lookup at Order Entry
 */
export function lookupCustomerHistoryByPhone(
  ctx: ActorSecurityContext,
  rawPhone: string
): {
  validPhone: boolean;
  normalizedPhone: string | null;
  totalOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  activeUnfinishedOrders: number;
  isBlacklisted: boolean;
  blacklistReasonBn: string | null;
  hasDuplicateWithin24h: boolean;
  recentOrderNos: string[];
  savedProfile: CustomerDefaultProfileRecord | null;
} {
  const norm = normalizeBdPhone(rawPhone);
  if (!norm) {
    return {
      validPhone: false,
      normalizedPhone: null,
      totalOrders: 0,
      deliveredOrders: 0,
      returnedOrders: 0,
      activeUnfinishedOrders: 0,
      isBlacklisted: false,
      blacklistReasonBn: null,
      hasDuplicateWithin24h: false,
      recentOrderNos: [],
      savedProfile: null,
    };
  }

  const erpState = readErpState();
  const adminStore = readAdminStore();
  const matching = erpState.orders.filter((o) => o.customerPhone === norm);
  const nowMs = Date.now();

  const hasDuplicateWithin24h = matching.some((o) => {
    const createdMs = new Date(o.createdAt).getTime();
    return (
      o.status !== 'cancelled' &&
      nowMs - createdMs <= 24 * 60 * 60 * 1000
    );
  });

  const blacklistReasonBn = adminStore.blacklistedPhones[norm] ?? null;
  const savedProfile = getCustomerDefaultProfileByPhone(norm);

  return {
    validPhone: true,
    normalizedPhone: norm,
    totalOrders: matching.length,
    deliveredOrders: matching.filter((o) => o.status === 'delivered').length,
    returnedOrders: matching.filter((o) => o.status === 'returned').length,
    activeUnfinishedOrders: matching.filter(
      (o) => o.status !== 'delivered' && o.status !== 'cancelled'
    ).length,
    isBlacklisted: Boolean(blacklistReasonBn),
    blacklistReasonBn,
    hasDuplicateWithin24h,
    recentOrderNos: matching.slice(0, 5).map((o) => o.orderNo),
    savedProfile,
  };
}

/**
 * Module A: Smart Order Entry by Staff (with Duplicate Override & Role Discount Limit Check)
 */
export function createSmartAdminOrder(
  ctx: ActorSecurityContext,
  input: CreateOrderInput & {
    duplicateOverrideReason?: string;
    customDiscountPoisha?: Poisha;
  }
): {
  success: boolean;
  errorBn?: string;
  orderNo?: string;
} {
  if (!isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'অর্ডার এন্ট্রির আগে প্রথম লগইন পাসওয়ার্ড ও 2FA সম্পন্ন করুন।',
    };
  }

  const history = lookupCustomerHistoryByPhone(ctx, input.customerPhone);
  if (
    history.hasDuplicateWithin24h &&
    (!input.duplicateOverrideReason ||
      input.duplicateOverrideReason.trim().length < 4)
  ) {
    return {
      success: false,
      errorBn:
        'ডুপ্লিকেট অর্ডার গার্ড: এই নম্বরে গত ২৪ ঘণ্টায় একটি সক্রিয় অর্ডার রয়েছে। অর্ডার নিতে হলে ওভাররাইড কারণ (Override Reason) লিখুন।',
    };
  }

  const created = createStorefrontOrder(input);
  if (!created.success || !created.order) {
    return {
      success: false,
      errorBn: created.errorBn ?? 'অর্ডার তৈরি করতে সমস্যা হয়েছে।',
    };
  }

  const adminStore = readAdminStore();
  adminStore.orderMeta[created.order.orderNo] = {
    orderNo: created.order.orderNo,
    callAttempts: 0,
    lastCalledAt: null,
    internalStaffNote: input.internalStaffNote ?? '',
    addressOverrideReason: input.duplicateOverrideReason ?? null,
  };

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'SMART_ORDER_CREATED',
    targetType: 'order',
    targetId: created.order.orderNo,
    summaryBn: `${ctx.username} নতুন অর্ডার ${created.order.orderNo} (${input.source}) এন্ট্রি করেছেন।`,
    metadata: {
      source: input.source,
      duplicateOverrideReason: input.duplicateOverrideReason ?? null,
    },
  });

  writeAdminStore(adminStore);
  return {
    success: true,
    orderNo: created.order.orderNo,
  };
}

/** টাকার পরিমাণ বাংলা ফরম্যাটে (সহজ মেসেজের জন্য)। */
function takaBn(poisha: number): string {
  const taka = poisha / 100;
  return `৳${Number.isInteger(taka) ? taka.toLocaleString('en-US') : taka.toFixed(2)}`;
}

/**
 * এক ধাপে ম্যানুয়াল বিকাশ অগ্রিম যাচাই।
 *
 * পুরো নিয়ম এক জায়গায়: দাবিটা থাকে (বা তৈরি হয়) → যাচাই হয় → অর্ডারের
 * advancePaidPoisha / COD ঠিক পরিমাণে আপডেট হয়। অপারেটরকে আর "ধাপ ১ / ধাপ ২"
 * ভাবতে হয় না; একই ডাকে তিনটি অবস্থাই সামলানো হয়:
 *   • নতুন TrxID        → দাবি তৈরি করে সাথে সাথেই যাচাই
 *   • অপেক্ষমাণ দাবি    → যাচাই
 *   • আগেই যাচাই হওয়া  → পরিষ্কার "আগেই যাচাই হয়েছে", কোনো টাকা দ্বিগুণ হয় না
 *
 * মেকার-চেকার নীতি অপরিবর্তিত: নিজের এন্ট্রি নিজে যাচাই করতে সুপার অ্যাডমিনকে
 * কমপক্ষে ৫ অক্ষরের কারণ দিতে হয়, সেটাই অডিট লগে যায়।
 */
export function verifyAdvancePayment(
  ctx: ActorSecurityContext,
  input: {
    orderNo: string;
    trxId: string;
    amountPoisha?: number;
    senderPhone?: string;
    reasonBn?: string;
  }
): {
  success: boolean;
  code?:
    | 'ORDER_NOT_FOUND'
    | 'ORDER_CLOSED'
    | 'INVALID_TRX'
    | 'DUPLICATE_TRX_ID'
    | 'INVALID_AMOUNT'
    | 'AMOUNT_EXCEEDS_DUE'
    | 'TRX_REJECTED'
    | 'MAKER_CHECKER';
  errorBn?: string;
  alreadyVerified?: boolean;
  advancePaidPoisha?: number;
  codCollectablePoisha?: number;
  paymentStatus?: PaymentStatus;
  messageBn?: string;
} {
  if (!hasModulePermission(ctx, 'finance', 'update')) {
    return {
      success: false,
      errorBn: 'অগ্রিম যাচাই করার অনুমতি আপনার রোলের নেই।',
    };
  }

  const orderNo = input.orderNo.trim().toUpperCase();
  const trxId = normalizeTrxId(input.trxId);
  if (trxId.length < 4) {
    return {
      success: false,
      code: 'INVALID_TRX',
      errorBn: 'বিকাশ TrxID কমপক্ষে ৪ অক্ষরের হতে হবে।',
    };
  }

  const state = readErpState();
  const order = state.orders.find((o) => o.orderNo.toUpperCase() === orderNo);
  if (!order) {
    return { success: false, code: 'ORDER_NOT_FOUND', errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।' };
  }

  if (order.status === 'cancelled' || order.status === 'returned') {
    return {
      success: false,
      code: 'ORDER_CLOSED',
      errorBn: 'বাতিল বা রিটার্ন হওয়া অর্ডারে অগ্রিম পেমেন্ট যাচাই বা যোগ করা যাবে না।',
    };
  }

  // Global cross-order duplicate check BEFORE maker-checker so operators get an immediate clear error
  const crossOrderDup = findDuplicateBkashTrxId(state, trxId, orderNo);
  if (crossOrderDup) {
    return {
      success: false,
      code: 'DUPLICATE_TRX_ID',
      errorBn: `এই বিকাশ TrxID (${trxId}) ইতোমধ্যে অর্ডার ${crossOrderDup.conflictOrderNo}-এ ব্যবহৃত হয়েছে। একই TrxID একাধিক অর্ডারে ব্যবহার করা যাবে না।`,
    };
  }

  const existing = (state.manualBkashSubmissions ?? []).find(
    (sub) => sub.orderNo.toUpperCase() === orderNo && normalizeTrxId(sub.trxId) === trxId
  );

  if (existing?.status === 'approved') {
    return {
      success: true,
      alreadyVerified: true,
      advancePaidPoisha: order.advancePaidPoisha,
      codCollectablePoisha: order.codCollectablePoisha,
      paymentStatus: order.paymentStatus,
      messageBn: `এই TrxID (${trxId}) আগেই যাচাই করা হয়েছে — নতুন করে কিছু যোগ হয়নি।`,
    };
  }
  if (existing?.status === 'rejected') {
    return {
      success: false,
      code: 'TRX_REJECTED',
      errorBn: `এই TrxID (${trxId}) আগে প্রত্যাখ্যান করা হয়েছে। গ্রাহক আসল TrxID দিলে সেটি দিয়ে যাচাই করুন।`,
    };
  }

  const reason = input.reasonBn?.trim() ?? '';

  if (!existing) {
    const amountPoisha = input.amountPoisha;
    if (!amountPoisha || !Number.isSafeInteger(amountPoisha) || amountPoisha <= 0) {
      return {
        success: false,
        code: 'INVALID_AMOUNT',
        errorBn: 'কত টাকা এসেছে সেটি লিখুন (টাকায়, পূর্ণ সংখ্যায়)।',
      };
    }
    const duePoisha = Math.max(0, order.totalPayablePoisha - order.advancePaidPoisha);
    if (amountPoisha > duePoisha) {
      return {
        success: false,
        code: 'AMOUNT_EXCEEDS_DUE',
        errorBn: `বাকি ${takaBn(duePoisha)} এর বেশি অগ্রিম যাচাই করা যাবে না।`,
      };
    }
    const senderPhone = normalizeBdPhone(normalizeDigits(input.senderPhone ?? order.customerPhone));
    if (!senderPhone) {
      return { success: false, errorBn: 'প্রেরকের সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।' };
    }
    // Check maker-checker BEFORE creating the submission so a rejected self-entry
    // never pollutes the ledger with an orphan pending submission.
    const canSelfApprove = ctx.roleSlug === 'super_admin' && reason.length >= 5;
    if (!canSelfApprove) {
      return {
        success: false,
        code: 'MAKER_CHECKER',
        errorBn:
          ctx.roleSlug === 'super_admin'
            ? 'নতুন TrxID নিজে এন্ট্রি করে একসাথে যাচাই করতে হলে "যাচাইয়ের কারণ" ঘরে কমপক্ষে ৫ অক্ষরের নোট লিখুন (যেমন: বিকাশ SMS ও স্টেটমেন্ট মিলেছে)।'
            : 'মেকার-চেকার নীতির কারণে আপনি নিজে নতুন TrxID এন্ট্রি করে নিজেই যাচাই করতে পারবেন না — সুপার অ্যাডমিনকে দিয়ে যাচাই করান।',
      };
    }
    const created = submitManualBkashPayment({
      orderNo,
      senderPhone,
      trxId,
      submittedAmountPoisha: amountPoisha,
      idempotencyKey: `verify_advance_${orderNo}_${trxId}`,
      submittedByRole: ctx.roleSlug,
      submittedByUsername: ctx.username,
    });
    if (!created.success) {
      return {
        success: false,
        errorBn: created.errorBn ?? 'পেমেন্ট এন্ট্রি তৈরি করা যায়নি।',
      };
    }
  }

  // The operator sees the real bKash statement; the customer only typed a guess.
  // Honour the number in the verify form and correct the pending claim first.
  let correctedFromPoisha: number | null = null;
  if (
    existing &&
    (existing.status === 'pending_verification' || existing.status === 'under_review') &&
    typeof input.amountPoisha === 'number' &&
    input.amountPoisha > 0 &&
    input.amountPoisha !== existing.submittedAmountPoisha
  ) {
    const corrected = correctPendingManualBkashAmount(ctx, {
      orderNo,
      trxId,
      amountPoisha: input.amountPoisha,
    });
    if (!corrected.success) {
      return {
        success: false,
        code: 'INVALID_AMOUNT',
        errorBn: corrected.errorBn ?? 'দাবির পরিমাণ সংশোধন করা যায়নি।',
      };
    }
    correctedFromPoisha = corrected.previousAmountPoisha ?? null;
  }

  const review = reviewManualBkashSubmission(ctx, {
    orderNo,
    trxId,
    decision: 'approved',
    reviewNoteBn:
      reason.length >= 5
        ? reason
        : `TrxID ${trxId} যাচাই করা হয়েছে (${ctx.username})।`,
    selfApprovalOverride: reason.length >= 5 && ctx.roleSlug === 'super_admin',
    selfApprovalOverrideReasonBn: reason.length >= 5 ? reason : undefined,
  });

  if (!review.success) {
    const makerChecker = /মেকার-চেকার/.test(review.errorBn ?? '');
    return {
      success: false,
      code: makerChecker ? 'MAKER_CHECKER' : undefined,
      errorBn: makerChecker
        ? 'এই TrxID আপনি নিজেই এন্ট্রি করেছেন। মেকার-চেকার নীতির কারণে যাচাইয়ের কারণ লিখতে হবে (কমপক্ষে ৫ অক্ষর) — অথবা অন্য অপারেটরকে দিয়ে যাচাই করান।'
        : review.errorBn ?? 'অগ্রিম যাচাই করা যায়নি।',
    };
  }

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADVANCE_VERIFIED',
    targetType: 'order',
    targetId: orderNo,
    summaryBn: `অর্ডার ${orderNo}-এ বিকাশ TrxID (${trxId}) যাচাই করে অগ্রিম যোগ করা হয়েছে।`,
    metadata: {
      trxId,
      amountPoisha: review.submission?.submittedAmountPoisha ?? null,
      amountCorrectedFromPoisha: correctedFromPoisha,
      overrideUsed: reason.length >= 5 && ctx.roleSlug === 'super_admin',
    },
  });
  writeAdminStore(adminStore);

  const fresh = readErpState().orders.find((o) => o.orderNo.toUpperCase() === orderNo);
  const advance = fresh?.advancePaidPoisha ?? order.advancePaidPoisha;
  const cod = fresh?.codCollectablePoisha ?? order.codCollectablePoisha;
  return {
    success: true,
    advancePaidPoisha: advance,
    codCollectablePoisha: cod,
    paymentStatus: fresh?.paymentStatus ?? order.paymentStatus,
    messageBn: `যাচাই সম্পন্ন — মোট অগ্রিম ${takaBn(advance)}, বাকি COD ${takaBn(cod)}।`,
  };
}

/**
 * Module N: Orders Grid Row & Bulk One-Click Actions
 */
export function executeOrderGridAction(
  ctx: ActorSecurityContext,
  payload: {
    orderNos: string[];
    actionType:
      | 'update_status'
      | 'fix_address'
      | 'verify_bkash'
      | 'book_courier'
      | 'log_call_attempt'
      | 'log_call_status'
      | 'add_staff_note'
      | 'attach_tracking';
    newStatus?: OrderStatus;
    courierProvider?: CourierProvider;
    callStatus?: ConfirmationCallStatus;
    callStatusNote?: string;
    streetAddress?: string;
    landmark?: string;
    addressOverrideReason?: string;
    staffNote?: string;
    /** Courier handover identity captured by the `attach_tracking` action. */
    trackingCode?: string;
    consignmentId?: string;
    customCourierName?: string | null;
    customTrackingUrl?: string | null;
    advanceToStatus?: 'shipped' | 'out_for_delivery';
    /** Super-admin override reason when verifying a self-entered TrxID. */
    selfApprovalOverrideReasonBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  results: Array<{ orderNo: string; ok: boolean; messageBn: string }>;
} {
  if (!isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'প্রথম লগইন পাসওয়ার্ড ও 2FA সম্পন্ন না করে অ্যাকশন নেওয়া যাবে না।',
      results: [],
    };
  }

  if (ctx.roleSlug === 'vendor' || !hasModulePermission(ctx, 'orders', 'update')) {
    return { success: false, errorBn: 'এই অর্ডার অ্যাকশন করার অনুমতি নেই।', results: [] };
  }

  const erpState = readErpState();
  let adminStore = readAdminStore();
  const results: Array<{ orderNo: string; ok: boolean; messageBn: string }> = [];

  for (const orderNo of payload.orderNos) {
    let ord = erpState.orders.find(
      (o) => o.orderNo.toUpperCase() === orderNo.trim().toUpperCase()
    );
    if (!ord) {
      results.push({
        orderNo,
        ok: false,
        messageBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
      });
      continue;
    }

    const meta = adminStore.orderMeta[ord.orderNo] ?? {
      orderNo: ord.orderNo,
      callAttempts: 0,
      lastCalledAt: null,
      internalStaffNote: '',
      addressOverrideReason: null,
    };

    const selectedOrderNo = ord.orderNo;
    const transition = (toState: OrderStatus): { success: boolean; errorBn?: string } => {
      if (!ord) return { success: false };
      writeErpState(erpState);
      writeAdminStore(adminStore);
      const result = executeOrderStateTransition({ orderNo: ord.orderNo, toState,
        actorUsername: ctx.username, actorRole: ctx.roleSlug,
        idempotencyKey: `grid:${ctx.userId}:${ord.orderNo}:${ord.status}:${toState}`,
        reasonBn: payload.staffNote?.trim() || payload.callStatusNote?.trim() || 'অনুমোদিত অর্ডার কার্যক্রম',
      });
      Object.assign(erpState, readErpState());
      // Rebind (not mutate) so results already collected for earlier orders in
      // this batch are not overwritten by a stale snapshot.
      adminStore = readAdminStore();
      ord = erpState.orders.find(order => order.orderNo === selectedOrderNo)!;
      return result;
    };

    if (payload.actionType === 'update_status' && payload.newStatus) {
      const prevStatus = ord.status;
      const changed = transition(payload.newStatus);
      if (!changed.success) { results.push({ orderNo: ord.orderNo, ok: false, messageBn: changed.errorBn || 'অবস্থা পরিবর্তন করা যায়নি।' }); continue; }
      if (payload.newStatus === 'cancelled' || payload.newStatus === 'returned') {
        const closedAt = new Date().toISOString();
        let closedSubs = false;
        for (const sub of erpState.manualBkashSubmissions ?? []) {
          if (
            sub.orderNo.toUpperCase() === ord.orderNo.toUpperCase() &&
            (sub.status === 'pending_verification' || sub.status === 'under_review')
          ) {
            sub.status = 'rejected';
            sub.reviewedByUsername = ctx.username;
            sub.reviewedAt = closedAt;
            sub.reviewNoteBn = 'অর্ডার বাতিল বা রিটার্ন হওয়ায় স্বয়ংক্রিয়ভাবে বাতিল হয়েছে।';
            closedSubs = true;
          }
        }
        if (closedSubs) {
          writeErpState(erpState);
        }
      }
      ord.nextBestAction = deriveNextBestAction(ord);

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'ORDER_STATUS_CHANGED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারের স্ট্যাটাস ${prevStatus} থেকে ${payload.newStatus}-এ পরিবর্তন করা হয়েছে।`,
        metadata: { prevStatus, newStatus: payload.newStatus },
      });

      results.push({
        orderNo: ord.orderNo,
        ok: true,
        messageBn: `স্ট্যাটাস ${payload.newStatus}-এ আপডেট হয়েছে।`,
      });
    } else if (payload.actionType === 'attach_tracking') {
      const nextTracking = cleanCourierIdentifier(
        payload.trackingCode?.trim() || ord.trackingCode?.trim() || ''
      );
      const nextConsignment =
        payload.consignmentId !== undefined
          ? cleanCourierIdentifier(payload.consignmentId)
          : cleanCourierIdentifier(ord.consignmentId);
      const placeholderTrackings = new Set([
        'none',
        'n/a',
        'na',
        'null',
        'undefined',
        'nil',
        '-',
        '--',
        'pending',
        'test',
        'tbd',
        'xxx',
        'dummy',
        'sample',
        'consignment_id=none',
      ]);
      const lowerTracking = nextTracking.toLowerCase();
      const validTrackingPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;
      if (
        !nextTracking ||
        nextTracking.length < 3 ||
        nextTracking.length > 64 ||
        placeholderTrackings.has(lowerTracking) ||
        lowerTracking.includes('consignment_id=none') ||
        /^[._-]+$/.test(nextTracking) ||
        !validTrackingPattern.test(nextTracking)
      ) {
        results.push({
          orderNo: ord.orderNo,
          ok: false,
          messageBn:
            'সঠিক কুরিয়ার ট্র্যাকিং কোড আবশ্যক (URL, প্রশ্নবোধক চিহ্ন, N/A বা none গ্রহণযোগ্য নয়)।',
        });
        continue;
      }
      if (
        ![
          'pending_confirmation',
          'confirmed',
          'packed',
          'shipped',
          'out_for_delivery',
          'delivered',
        ].includes(ord.status)
      ) {
        results.push({
          orderNo: ord.orderNo,
          ok: false,
          messageBn:
            'বাতিল বা রিটার্ন হওয়া অর্ডারে কুরিয়ার ও ট্র্যাকিং তথ্য আপডেট করা যাবে না।',
        });
        continue;
      }

      const currentOrderNo = ord.orderNo;
      const nextProvider = payload.courierProvider ?? ord.courierProvider ?? 'steadfast';
      if (nextProvider === 'redx') {
        results.push({
          orderNo: ord.orderNo,
          ok: false,
          messageBn: 'RedX কুরিয়ার বর্তমানে সক্রিয় নয়; Steadfast, Pathao, ডাক বিভাগ বা কাস্টম নির্বাচন করুন।',
        });
        continue;
      }
      const dupCourierConflict = findDuplicateCourierIdentifier(erpState, {
        trackingCode: nextTracking,
        consignmentId: nextConsignment || null,
        excludeOrderNo: currentOrderNo,
      });
      if (dupCourierConflict) {
        results.push({
          orderNo: ord.orderNo,
          ok: false,
          messageBn:
            dupCourierConflict.field === 'consignmentId'
              ? `কনসাইনমেন্ট আইডি "${dupCourierConflict.value}" ইতোমধ্যে অর্ডার/পার্সেল ${dupCourierConflict.conflictRef}-এ ব্যবহৃত হয়েছে। ডুপ্লিকেট কনসাইনমেন্ট আইডি গ্রহণযোগ্য নয়।`
              : `ট্র্যাকিং কোড "${dupCourierConflict.value}" ইতোমধ্যে অর্ডার/পার্সেল ${dupCourierConflict.conflictRef}-এ ব্যবহৃত হয়েছে। ডুপ্লিকেট ট্র্যাকিং আইডি গ্রহণযোগ্য নয়।`,
        });
        continue;
      }
      const rawCustomName =
        payload.customCourierName !== undefined
          ? (payload.customCourierName ?? '').trim()
          : (ord.customCourierName ?? '').trim();

      if (nextProvider === 'manual' && rawCustomName.length < 2) {
        results.push({
          orderNo: ord.orderNo,
          ok: false,
          messageBn: 'কাস্টম কুরিয়ার নির্বাচন করলে কুরিয়ারের নাম দেওয়া আবশ্যক।',
        });
        continue;
      }

      const rawCustomUrl =
        payload.customTrackingUrl !== undefined
          ? (payload.customTrackingUrl ?? '').trim()
          : (ord.customTrackingUrl ?? '').trim();

      if (rawCustomUrl) {
        let validUrl = false;
        let hasCtrl = false;
        for (let i = 0; i < rawCustomUrl.length; i += 1) {
          const code = rawCustomUrl.charCodeAt(i);
          if (code <= 0x1f || code === 0x7f) {
            hasCtrl = true;
            break;
          }
        }
        if (!hasCtrl) {
          try {
            const parsedUrl = new URL(rawCustomUrl);
            validUrl =
              (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') &&
              !parsedUrl.username &&
              !parsedUrl.password;
          } catch {
            validUrl = false;
          }
        }
        if (!validUrl) {
          results.push({
            orderNo: ord.orderNo,
            ok: false,
            messageBn: 'ট্র্যাকিং লিংক অবশ্যই সঠিক http:// বা https:// URL হতে হবে।',
          });
          continue;
        }
      }

      const prevTracking = ord.trackingCode;
      const prevProvider = ord.courierProvider;
      const prevCustomCourier = ord.customCourierName ?? null;
      const prevCustomUrl = ord.customTrackingUrl ?? null;

      ord.courierProvider = nextProvider;
      ord.customCourierName = nextProvider === 'manual' ? rawCustomName : null;
      ord.trackingCode = nextTracking;
      if (payload.consignmentId !== undefined) {
        ord.consignmentId = nextConsignment || null;
      }
      if (payload.customTrackingUrl !== undefined) {
        ord.customTrackingUrl = rawCustomUrl || null;
      }

      let statusNoteBn = '';
      if (payload.advanceToStatus === 'shipped' && ord.status === 'packed') {
        const stepped = transition('shipped');
        if (!stepped.success) {
          results.push({
            orderNo: ord.orderNo,
            ok: false,
            messageBn: stepped.errorBn || 'শিপড স্ট্যাটাসে পরিবর্তন করা যায়নি।',
          });
          continue;
        }
        statusNoteBn = ' এবং অর্ডার শিপড হয়েছে';
      } else if (payload.advanceToStatus === 'out_for_delivery') {
        if (ord.status === 'packed') {
          const step1 = transition('shipped');
          if (!step1.success) {
            results.push({
              orderNo: ord.orderNo,
              ok: false,
              messageBn: step1.errorBn || 'শিপড ধাপ সম্পন্ন করা যায়নি।',
            });
            continue;
          }
        }
        if (ord.status === 'shipped') {
          const step2 = transition('out_for_delivery');
          if (!step2.success) {
            results.push({
              orderNo: ord.orderNo,
              ok: false,
              messageBn: step2.errorBn || 'আউট ফর ডেলিভারি স্ট্যাটাসে পরিবর্তন করা যায়নি।',
            });
            continue;
          }
          statusNoteBn = ' এবং আউট ফর ডেলিভারি নিশ্চিত হয়েছে';
        }
      }

      ord.nextBestAction = deriveNextBestAction(ord, erpState.manualBkashSubmissions);

      const courierDisplay =
        ord.courierProvider === 'manual' && ord.customCourierName
          ? ord.customCourierName
          : ord.courierProvider;

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'ORDER_COURIER_TRACKING_ATTACHED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারে কুরিয়ার (${courierDisplay}) ট্র্যাকিং কোড ${nextTracking}${ord.customTrackingUrl ? ' ও কাস্টম ট্র্যাকিং লিংক' : ''} সংযুক্ত করা হয়েছে${statusNoteBn}।`,
        metadata: {
          prevProvider,
          prevCustomCourier,
          prevTracking,
          prevCustomUrl,
          courierProvider: ord.courierProvider,
          customCourierName: ord.customCourierName ?? null,
          trackingCode: ord.trackingCode,
          consignmentId: ord.consignmentId,
          customTrackingUrl: ord.customTrackingUrl ?? null,
          status: ord.status,
        },
      });
      results.push({
        orderNo: ord.orderNo,
        ok: true,
        messageBn: `কুরিয়ার (${courierDisplay}) ও ট্র্যাকিং ${nextTracking} সংরক্ষিত হয়েছে${statusNoteBn}।`,
      });
    } else if (payload.actionType === 'fix_address') {
      if (payload.streetAddress) {
        ord.streetAddress = payload.streetAddress.trim();
      }
      if (typeof payload.landmark === 'string') {
        ord.landmark = payload.landmark.trim();
      }
      const quality = evaluateAddressQuality({
        districtId: ord.districtId,
        upazilaId: ord.upazilaId,
        streetAddress: ord.streetAddress,
        landmark: ord.landmark,
        customerPhone: ord.customerPhone,
      });
      ord.addressQualityScore = quality.score;
      ord.addressFlags = quality.flags;
      ord.nextBestAction = deriveNextBestAction(ord);

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'ORDER_ADDRESS_UPDATED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারের ঠিকানা আপডেট করা হয়েছে (স্কোর: ${quality.score}%)।`,
        metadata: { score: quality.score },
      });

      results.push({
        orderNo: ord.orderNo,
        ok: true,
        messageBn: `ঠিকানা আপডেট সম্পন্ন (কোয়ালিটি স্কোর: ${quality.score}%)।`,
      });
    } else if (payload.actionType === 'verify_bkash') {
      // An explicit note always wins. When the grid's one-click verify button is
      // used we still record an auditable trail: the maker-checker guard below
      // refuses to let the admin who entered the TrxID approve it alone.
      const verificationNote =
        payload.staffNote?.trim() ||
        `গ্রিড থেকে TrxID ${ord.manualPaymentTrxId ?? 'N/A'} যাচাই ও অনুমোদন।`;
      writeErpState(erpState);
      writeAdminStore(adminStore);
      const overrideReason = payload.selfApprovalOverrideReasonBn?.trim();
      const selfApprovalOverride =
        Boolean(overrideReason && overrideReason.length >= 5) &&
        ctx.roleSlug === 'super_admin';
      const reviewRes = reviewManualBkashSubmission(ctx, {
        orderNo: ord.orderNo,
        decision: 'approved',
        reviewNoteBn: verificationNote,
        selfApprovalOverride,
        selfApprovalOverrideReasonBn: selfApprovalOverride ? overrideReason : undefined,
      });
      if (!reviewRes.success) {
        const failureBn = reviewRes.errorBn ?? 'বিকাশ পেমেন্ট ভেরিফাই করা যায়নি।';
        results.push({
          orderNo: ord.orderNo,
          ok: false,
          // The grid cannot collect the audited reason, so point the operator at
          // the one place that can instead of leaving a bare policy refusal.
          messageBn: failureBn.includes('মেকার-চেকার')
            ? `${failureBn} অর্ডারটি খুলে পেমেন্ট অংশে "কারণসহ ভেরিফাই করুন" দিয়ে কারণ লিখে যাচাই করুন।`
            : failureBn,
        });
        continue;
      }

      // Sync updated order state after reviewManualBkashSubmission
      const refreshedErp = readErpState();
      Object.assign(erpState, refreshedErp);
      adminStore = readAdminStore();
      ord = erpState.orders.find(order => order.orderNo === selectedOrderNo)!;
      const refreshedOrd = refreshedErp.orders.find(
        (o) => o.orderNo === selectedOrderNo
      );
      if (refreshedOrd) {
        ord.advancePaidPoisha = refreshedOrd.advancePaidPoisha;
        ord.codCollectablePoisha = refreshedOrd.codCollectablePoisha;
        ord.paymentStatus = refreshedOrd.paymentStatus;
      } else {
        ord.paymentStatus = 'paid_verified';
      }
      ord.nextBestAction = deriveNextBestAction(ord);

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'MANUAL_BKASH_VERIFIED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারের বিকাশ TrxID (${ord.manualPaymentTrxId ?? 'N/A'}) মেকার-চেকার নিয়মে ভেরিফাই করা হয়েছে।`,
        metadata: {
          trxId: ord.manualPaymentTrxId,
          advancePaidPoisha: ord.advancePaidPoisha,
          codCollectablePoisha: ord.codCollectablePoisha,
        },
      });

      results.push({
        orderNo: ord.orderNo,
        ok: true,
        messageBn: 'বিকাশ পেমেন্ট ভেরিফাইড মার্ক করা হয়েছে।',
      });
    } else if (payload.actionType === 'book_courier') {
      results.push({ orderNo: ord.orderNo, ok: false, messageBn: 'যাচাইকৃত adapter বা প্রকৃত বুকিং রেফারেন্স ছাড়া কুরিয়ার বুকিং করা যাবে না।' });
    } else if (payload.actionType === 'log_call_attempt') {
      meta.callAttempts += 1;
      meta.lastCalledAt = new Date().toISOString();
      if (payload.staffNote) {
        meta.internalStaffNote = payload.staffNote.trim();
      }
      adminStore.orderMeta[ord.orderNo] = meta;

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'ORDER_CALL_LOGGED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারে কনফার্মেশন কল রেকর্ড করা হয়েছে (মোট কল: ${meta.callAttempts})।`,
        metadata: { callAttempts: meta.callAttempts },
      });

      results.push({
        orderNo: ord.orderNo,
        ok: true,
        messageBn: `কল লগ আপডেট হয়েছে (মোট চেষ্টা: ${meta.callAttempts})।`,
      });
    } else if (payload.actionType === 'add_staff_note') {
      meta.internalStaffNote = (payload.staffNote ?? '').trim();
      adminStore.orderMeta[ord.orderNo] = meta;

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'ORDER_STAFF_NOTE_UPDATED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারে স্টাফ নোট যুক্ত করা হয়েছে।`,
        metadata: {},
      });

      results.push({
        orderNo: ord.orderNo,
        ok: true,
        messageBn: 'স্টাফ নোট সংরক্ষিত হয়েছে।',
      });
    } else if (payload.actionType === 'log_call_status') {
      meta.callAttempts += 1;
      meta.lastCalledAt = new Date().toISOString();
      const statusOutcome = payload.callStatus ?? 'confirmed_yes';
      meta.callStatus = statusOutcome;
      if (payload.callStatusNote) {
        meta.callStatusNote = payload.callStatusNote.trim();
      }
      if (payload.staffNote) {
        meta.internalStaffNote = payload.staffNote.trim();
      }

      let outcomeMessageBn: string;
      if (statusOutcome === 'confirmed_yes') {
        if (ord.status === 'pending_confirmation') {
          const result = transition('confirmed');
          if (!result.success) { results.push({ orderNo: ord.orderNo, ok: false, messageBn: result.errorBn || 'অর্ডার নিশ্চিত করা যায়নি।' }); continue; }
        }
        ord.nextBestAction = deriveNextBestAction(ord);
        outcomeMessageBn = 'কল কনফার্মড: অর্ডার নিশ্চিত করা হয়েছে (Confirmed)';
      } else if (statusOutcome === 'cancelled_no') {
        const result = transition('cancelled');
        if (!result.success) { results.push({ orderNo: ord.orderNo, ok: false, messageBn: result.errorBn || 'অর্ডার বাতিল করা যায়নি।' }); continue; }
        ord.nextBestAction = deriveNextBestAction(ord);
        outcomeMessageBn = 'কল বাতিল: গ্রাহকের অনুরোধে অর্ডার বাতিল করা হয়েছে (Cancelled)';
      } else if (statusOutcome === 'not_answered_busy') {
        outcomeMessageBn = `কল রিসিভ হয়নি / ব্যস্ত (মোট কল চেষ্টা: ${meta.callAttempts})`;
      } else {
        outcomeMessageBn = 'পরে কল করার অনুরোধ লগ করা হয়েছে (Call Back Later)';
      }

      adminStore.orderMeta[ord.orderNo] = meta;

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'ORDER_CALL_STATUS_LOGGED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারে কল ফলাফল রেকর্ড করা হয়েছে: ${statusOutcome} (${outcomeMessageBn})।`,
        metadata: {
          callStatus: statusOutcome,
          callAttempts: meta.callAttempts,
          note: payload.callStatusNote ?? null,
        },
      });

      results.push({
        orderNo: ord.orderNo,
        ok: true,
        messageBn: outcomeMessageBn,
      });
    }
  }

  writeErpState(erpState);
  writeAdminStore(adminStore);

  return {
    success: results.every((r) => r.ok),
    results,
  };
}

/**
 * Module N: Comprehensive Order & Financial Editor (Admin Master Edit)
 * Allows editing all customer fields, item quantities/pricing, discounts, delivery fees,
 * advance payments, courier assignments & tracking IDs with zero-float integer poisha math.
 */
export interface UpdateFullOrderPayload {
  orderNo: string;
  customerName: string;
  customerPhone: string;
  divisionId?: number;
  districtId: number;
  upazilaId: number;
  streetAddress: string;
  landmark?: string;
  postCode?: string;
  postOffice?: string;
  recipientCity?: string;
  recipientZone?: string;
  recipientArea?: string;
  pathaoItemType?: PathaoItemType;
  pathaoStoreName?: string;
  totalWeightGrams?: number;
  specialInstruction?: string;
  bdPostServiceType?: BdPostServiceType;
  bdPostDeclaredValuePoisha?: Poisha;
  items?: Array<{
    productId?: string;
    variantId: string;
    quantity: number;
    unitSalePricePoisha?: Poisha;
  }>;
  discountPoisha: Poisha;
  deliveryChargePoisha: Poisha;
  advancePaidPoisha: Poisha;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  manualPaymentTrxId?: string | null;
  courierProvider: CourierProvider;
  customCourierName?: string | null;
  customTrackingUrl?: string | null;
  consignmentId?: string | null;
  trackingCode?: string | null;
  status: OrderStatus;
  source: OrderSource;
  callStatus?: ConfirmationCallStatus;
  callStatusNote?: string;
  internalStaffNote?: string;
  addressOverrideReason?: string;
}

export function updateFullOrderDetails(
  ctx: ActorSecurityContext,
  payload: UpdateFullOrderPayload
): {
  success: boolean;
  errorBn?: string;
  order?: Partial<OrderGridRowDTO>;
} {
  if (!isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'প্রথম লগইন পাসওয়ার্ড ও 2FA সম্পন্ন না করে অর্ডার এডিট করা যাবে না।',
    };
  }

  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধু সুপার অ্যাডমিন সম্পূর্ণ অর্ডার বা আর্থিক তথ্য এডিট করতে পারেন।',
    };
  }

  const normPhone = normalizeBdPhone(payload.customerPhone);
  if (!normPhone) {
    return {
      success: false,
      errorBn:
        'গ্রাহকের ফোন নম্বরটি সঠিক নয়। ১১ ডিজিটের সঠিক বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 01712345678)।',
    };
  }

  const erpState = readErpState();
  const adminStore = readAdminStore();

  const ord = erpState.orders.find(
    (o) => o.orderNo.toUpperCase() === payload.orderNo.trim().toUpperCase()
  );
  if (!ord) {
    return {
      success: false,
      errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
    };
  }

  if (['cancelled', 'returned'].includes(ord.status)) {
    return {
      success: false,
      errorBn: 'বাতিল বা রিটার্ন সম্পন্ন অর্ডার এডিট করা যাবে না।',
    };
  }
  if (payload.status !== ord.status || payload.paymentStatus !== ord.paymentStatus ||
      payload.advancePaidPoisha !== ord.advancePaidPoisha ||
      (payload.manualPaymentTrxId?.trim() || null) !== (ord.manualPaymentTrxId || null) ||
      (payload.consignmentId?.trim() || null) !== (ord.consignmentId || null) ||
      (payload.trackingCode?.trim() || null) !== (ord.trackingCode || null) ||
      (payload.callStatus && payload.callStatus !== (adminStore.orderMeta[ord.orderNo]?.callStatus ?? 'pending'))) {
    return { success: false, errorBn: 'অর্ডার, পেমেন্ট ও শিপমেন্টের অবস্থা বদলাতে নির্দিষ্ট ওয়ার্কফ্লো ব্যবহার করুন।' };
  }
  if (!['cod', 'bkash_manual'].includes(payload.paymentMethod) ||
      !['manual', 'pathao', 'steadfast', 'bd_post'].includes(payload.courierProvider) ||
      ![payload.discountPoisha, payload.deliveryChargePoisha, payload.advancePaidPoisha].every(value => Number.isSafeInteger(value) && value >= 0) ||
      (payload.items && (payload.items.length === 0 || new Set(payload.items.map(item => item.variantId)).size !== payload.items.length))) {
    return { success: false, errorBn: 'সঠিক পূর্ণসংখ্যা পয়সা, স্বতন্ত্র ভ্যারিয়েন্ট ও অনুমোদিত পদ্ধতি নির্বাচন করুন।' };
  }
  const previousLines = erpState.orderLines.filter(line => line.orderId === ord.id).map(line => ({ ...line }));
  if (!previousLines.length) return { success: false, errorBn: 'ঐতিহাসিক অর্ডার লাইন নেই। সমন্বয় ছাড়া এডিট করা যাবে না।' };

  const prevSnapshot = {
    customerName: ord.customerName,
    customerPhone: ord.customerPhone,
    districtId: ord.districtId,
    upazilaId: ord.upazilaId,
    streetAddress: ord.streetAddress,
    landmark: ord.landmark,
    subtotalPoisha: ord.subtotalPoisha,
    discountPoisha: ord.discountPoisha,
    deliveryChargePoisha: ord.deliveryChargePoisha,
    totalPayablePoisha: ord.totalPayablePoisha,
    advancePaidPoisha: ord.advancePaidPoisha,
    codCollectablePoisha: ord.codCollectablePoisha,
    paymentMethod: ord.paymentMethod,
    paymentStatus: ord.paymentStatus,
    manualPaymentTrxId: ord.manualPaymentTrxId,
    courierProvider: ord.courierProvider,
    consignmentId: ord.consignmentId,
    trackingCode: ord.trackingCode,
    status: ord.status,
    source: ord.source,
    items: previousLines,
  };

  // 1. Handle items & quantities
  let subtotalPoisha = ord.subtotalPoisha;
  let snapTotalSupplierPayablePoisha = ord.snapTotalSupplierPayablePoisha ?? 0;

  if (payload.items && payload.items.length > 0) {
    const newOrderLines: InternalOrderLineRecord[] = [];
    let calculatedSubtotal: Poisha = 0;
    let calculatedSupplierPayable: Poisha = 0;

    for (const itemInput of payload.items) {
      if (!Number.isSafeInteger(itemInput.quantity) || itemInput.quantity < 1) {
        return { success: false, errorBn: 'পণ্যের পরিমাণ কমপক্ষে ১টি পূর্ণসংখ্যা হতে হবে।' };
      }

      const matchedProd = erpState.products.find((p) =>
        p.variants.some((v) => v.variantId === itemInput.variantId)
      );
      const matchedVar = matchedProd?.variants.find(
        (v) => v.variantId === itemInput.variantId
      );

      if (!matchedProd || !matchedVar) {
        return { success: false, errorBn: 'নির্বাচিত ভ্যারিয়েন্ট পাওয়া যায়নি। বিকল্প পণ্য স্বয়ংক্রিয়ভাবে বসানো যাবে না।' };
      }

      if (matchedProd && matchedVar) {
        const previousLine = erpState.orderLines.find((line) => line.orderId === ord.id && line.variantId === itemInput.variantId);
        const unitCost = previousLine?.snapSupplierCostPoisha ?? matchedVar.supplierCostPoisha;
        const unitProfit = previousLine?.snapSupplierProfitPoisha ?? matchedVar.supplierProfitPoisha;
        const unitPayable = previousLine?.snapSupplierPayablePoisha ?? matchedVar.supplierPayablePoisha;
        const unitPrice = itemInput.unitSalePricePoisha ?? previousLine?.snapUnitSalePricePoisha ?? matchedVar.salePricePoisha;
        const unitMargin = unitPrice - unitPayable;
        if (![unitCost, unitProfit, unitPayable, unitPrice, unitMargin, itemInput.quantity].every(Number.isSafeInteger) ||
            itemInput.quantity <= 0 || unitMargin < 0 || unitCost + unitProfit !== unitPayable) {
          return { success: false, errorBn: 'সঠিক পূর্ণসংখ্যা পয়সা, পরিমাণ এবং সাপ্লায়ার প্রদেয় অক্ষুণ্ণ থাকা আবশ্যক।' };
        }
        const lineSubtotal = unitPrice * itemInput.quantity;
        const lineSupplierPayable =
          unitPayable * itemInput.quantity;
        const lineNetMargin = unitMargin * itemInput.quantity;
        if (![lineSubtotal, lineSupplierPayable, lineNetMargin, calculatedSubtotal + lineSubtotal,
          calculatedSupplierPayable + lineSupplierPayable].every(Number.isSafeInteger)) {
          return { success: false, errorBn: 'অর্ডারের অর্থের পরিমাণ নিরাপদ পূর্ণসংখ্যা সীমার বাইরে।' };
        }

        calculatedSubtotal += lineSubtotal;
        calculatedSupplierPayable += lineSupplierPayable;

        newOrderLines.push({
          orderId: ord.id,
          productId: matchedProd.productId,
          variantId: matchedVar.variantId,
          vendorId: previousLine?.vendorId ?? matchedProd.vendorId,
          productNameBn: previousLine?.productNameBn ?? matchedProd.nameBn,
          productNameEn: previousLine ? previousLine.productNameEn : matchedProd.nameEn,
          variantTitleBn: previousLine?.variantTitleBn ?? matchedVar.titleBn,
          variantTitleEn: previousLine ? previousLine.variantTitleEn : matchedVar.titleEn,
          publicSku: previousLine?.publicSku ?? matchedVar.publicSku,
          internalVendorSku: previousLine?.internalVendorSku ?? matchedVar.internalVendorSku,
          quantity: itemInput.quantity,
          weightGrams: previousLine?.weightGrams ?? matchedVar.weightGrams,
          snapSupplierCostPoisha: unitCost,
          snapSupplierProfitPoisha: unitProfit,
          snapSupplierPayablePoisha: unitPayable,
          snapPlatformMarginPoisha: unitMargin,
          snapUnitSalePricePoisha: unitPrice,
          lineSubtotalPoisha: lineSubtotal,
          lineDiscountPoisha: 0,
          lineNetPlatformMarginPoisha: lineNetMargin,
        });
      }
    }

    if (newOrderLines.length > 0) {
      erpState.orderLines = erpState.orderLines.filter(
        (l) => l.orderId !== ord.id
      );
      erpState.orderLines.push(...newOrderLines);
      subtotalPoisha = calculatedSubtotal;
      snapTotalSupplierPayablePoisha = calculatedSupplierPayable;
    }
  }

  // 2. Strict Zero-Float Money Math (Rule A1)
  const discountPoisha = payload.discountPoisha;
  const deliveryChargePoisha = payload.deliveryChargePoisha;
  const totalPayablePoisha = subtotalPoisha - discountPoisha + deliveryChargePoisha;
  const advancePaidPoisha = payload.advancePaidPoisha;
  if (discountPoisha > subtotalPoisha - snapTotalSupplierPayablePoisha ||
      !Number.isSafeInteger(totalPayablePoisha) || totalPayablePoisha < advancePaidPoisha) {
    return { success: false, errorBn: 'ডিসকাউন্ট প্ল্যাটফর্ম মার্জিনের বেশি হতে পারবে না।' };
  }
  let remainingDiscount = discountPoisha;
  const amendedLines = erpState.orderLines.filter(line => line.orderId === ord.id);
  for (const line of amendedLines) {
    const margin = line.snapPlatformMarginPoisha * line.quantity;
    line.lineDiscountPoisha = Math.min(remainingDiscount, margin);
    line.lineNetPlatformMarginPoisha = margin - line.lineDiscountPoisha;
    remainingDiscount -= line.lineDiscountPoisha;
  }
  const isPreShipStage = ['pending_confirmation', 'confirmed', 'packed'].includes(
    ord.status
  );
  for (const variantId of new Set([...previousLines, ...amendedLines].map(line => line.variantId))) {
    const beforeQuantity = previousLines.filter(line => line.variantId === variantId).reduce((sum, line) => sum + line.quantity, 0);
    const afterQuantity = amendedLines.filter(line => line.variantId === variantId).reduce((sum, line) => sum + line.quantity, 0);
    const delta = afterQuantity - beforeQuantity;
    if (delta === 0) continue;
    const variant = erpState.products.flatMap(product => product.variants).find(item => item.variantId === variantId);
    if (!variant || !Number.isSafeInteger(delta)) {
      return { success: false, errorBn: 'ইনভেন্টরি মেলেনি বা পর্যাপ্ত স্টক নেই। আগে স্টক সমন্বয় করুন।' };
    }
    if (isPreShipStage) {
      if (
        variant.stockReserved + delta < 0 ||
        variant.stockAvailable - delta < 0 ||
        variant.stockReserved + delta > variant.stockOnHand
      ) {
        return { success: false, errorBn: 'ইনভেন্টরি মেলেনি বা পর্যাপ্ত স্টক নেই। আগে স্টক সমন্বয় করুন।' };
      }
      variant.stockReserved += delta;
      variant.stockAvailable -= delta;
    } else {
      if (
        variant.stockOnHand - delta < variant.stockReserved ||
        variant.stockAvailable - delta < 0
      ) {
        return { success: false, errorBn: 'ইনভেন্টরি মেলেনি বা পর্যাপ্ত স্টক নেই। আগে স্টক সমন্বয় করুন।' };
      }
      variant.stockOnHand -= delta;
      variant.stockAvailable -= delta;
    }
  }
  const codCollectablePoisha = Math.max(
    0,
    totalPayablePoisha - advancePaidPoisha
  );

  // 3. Address Quality & Risk Score Evaluation
  const dist = getDistrictById(payload.districtId);
  const upz = getUpazilaById(payload.upazilaId);
  const addressQuality = evaluateAddressQuality({
    districtId: payload.districtId,
    upazilaId: payload.upazilaId,
    streetAddress: payload.streetAddress,
    landmark: payload.landmark ?? '',
    customerPhone: normPhone,
  });

  const customerPastOrders = erpState.orders.filter(
    (o) => o.customerPhone === normPhone
  );
  const customerReturnedCount = customerPastOrders.filter(
    (o) => o.status === 'returned' || o.status === 'return_initiated'
  ).length;

  const blacklistStore = readAdminStore();
  const isCustomerBlacklisted = Boolean(
    normPhone && Object.prototype.hasOwnProperty.call(blacklistStore.blacklistedPhones, normPhone)
  );
  const riskResult = calculateOrderRiskScore({
    customerTotalOrders: customerPastOrders.length,
    customerReturnedOrders: customerReturnedCount,
    isCustomerBlacklisted,
    addressQualityScore: addressQuality.score,
    districtSuccessRateBp: 8800,
    totalPayablePoisha,
    source: payload.source,
  });

  const profitCalc = calculateAutoNetProfit({
    grossDeliveredSalesPoisha: subtotalPoisha,
    supplierPayablePoisha: snapTotalSupplierPayablePoisha,
    promoDiscountPoisha: discountPoisha,
    adSpendPoisha: 0,
    packagingCostPoisha: 1500,
    unrecoveredCourierChargePoisha: 0,
    returnLossPoisha: 0,
    damageLossPoisha: 0,
    otherExpensePoisha: 0,
  });

  // 4. Mutate Order Record
  const normPostCode = payload.postCode
    ? normalizeDigits(payload.postCode).replace(/\D/g, '').slice(0, 4)
    : undefined;
  const divisionInfo = getDivisionForDistrict(payload.districtId);
  const dirResolved = resolveDirectoryDefaultsForGeo({
    districtId: payload.districtId,
    upazilaId: payload.upazilaId,
    existingPostCode: normPostCode ?? ord.postCode,
    existingArea: payload.recipientArea ?? ord.recipientArea,
    existingPostOffice: payload.postOffice ?? ord.postOffice,
  });
  const geoResolved = resolveGeoCourierDefaults({
    districtId: payload.districtId,
    upazilaId: payload.upazilaId,
    streetAddress: payload.streetAddress,
    landmark: payload.landmark ?? '',
    existingPostCode: normPostCode ?? ord.postCode ?? dirResolved.postCode,
    existingCity: payload.recipientCity ?? ord.recipientCity,
    existingZone: payload.recipientZone ?? ord.recipientZone,
    existingArea: payload.recipientArea ?? ord.recipientArea ?? dirResolved.area,
  });

  ord.customerName = payload.customerName.trim();
  ord.customerPhone = normPhone;
  ord.divisionId = payload.divisionId ?? divisionInfo?.id ?? dirResolved.divisionId;
  ord.divisionNameBn = divisionInfo?.name_bn ?? ord.divisionNameBn;
  ord.divisionNameEn = divisionInfo?.name_en ?? ord.divisionNameEn;
  ord.districtId = payload.districtId;
  ord.districtNameBn = dist?.name_bn ?? ord.districtNameBn;
  ord.upazilaId = payload.upazilaId;
  ord.upazilaNameBn = upz?.name_bn ?? ord.upazilaNameBn;
  ord.streetAddress = payload.streetAddress.trim();
  ord.landmark = (payload.landmark ?? '').trim();
  ord.postCode = normPostCode || dirResolved.postCode || geoResolved.postCode;
  ord.postOffice = payload.postOffice?.trim() || dirResolved.postOffice;
  ord.recipientCity = payload.recipientCity?.trim() || geoResolved.recipientCity;
  ord.recipientZone = payload.recipientZone?.trim() || geoResolved.recipientZone;
  ord.recipientArea =
    payload.recipientArea?.trim() || dirResolved.area || geoResolved.recipientArea;
  ord.pathaoItemType =
    payload.pathaoItemType ||
    ord.pathaoItemType ||
    erpState.siteSettings.pathaoDefaultItemType ||
    'parcel';
  ord.pathaoStoreName =
    payload.pathaoStoreName?.trim() ||
    ord.pathaoStoreName ||
    erpState.siteSettings.pathaoDefaultStoreName ||
    'Panchabindu Store';
  ord.totalWeightGrams =
    payload.totalWeightGrams && payload.totalWeightGrams > 0
      ? Math.round(payload.totalWeightGrams)
      : computeOrderWeightGrams(ord, amendedLines, erpState.products);
  ord.itemDescSummary = buildOrderItemSummary(ord, amendedLines).desc;
  if (payload.specialInstruction !== undefined) {
    ord.specialInstruction = payload.specialInstruction.trim();
  }
  ord.bdPostServiceType =
    payload.bdPostServiceType ||
    ord.bdPostServiceType ||
    erpState.siteSettings.defaultBdPostServiceType ||
    (codCollectablePoisha > 0 ? 'VPP_PARCEL' : 'REGISTERED_PARCEL');
  ord.bdPostDeclaredValuePoisha =
    payload.bdPostDeclaredValuePoisha ?? subtotalPoisha;
  ord.addressQualityScore = addressQuality.score;
  ord.addressFlags = addressQuality.flags;
  ord.subtotalPoisha = subtotalPoisha;
  ord.discountPoisha = discountPoisha;
  ord.deliveryChargePoisha = deliveryChargePoisha;
  ord.totalPayablePoisha = totalPayablePoisha;
  ord.advancePaidPoisha = advancePaidPoisha;
  ord.codCollectablePoisha = codCollectablePoisha;
  ord.paymentMethod = payload.paymentMethod;
  if (
    advancePaidPoisha > 0 &&
    (payload.paymentStatus === 'paid_verified' ||
      payload.paymentStatus === 'partial_verified')
  ) {
    ord.paymentStatus =
      codCollectablePoisha === 0 ? 'paid_verified' : 'partial_verified';
  } else {
    ord.paymentStatus = payload.paymentStatus;
  }
  ord.manualPaymentTrxId = payload.manualPaymentTrxId?.trim() || null;
  ord.courierProvider = payload.courierProvider;
  if (payload.customCourierName !== undefined) {
    ord.customCourierName =
      payload.courierProvider === 'manual'
        ? payload.customCourierName?.trim() || null
        : null;
  } else if (payload.courierProvider !== 'manual') {
    ord.customCourierName = null;
  }
  if (payload.customTrackingUrl !== undefined) {
    ord.customTrackingUrl = payload.customTrackingUrl?.trim() || null;
  }
  ord.consignmentId = payload.consignmentId?.trim() || null;
  ord.trackingCode = payload.trackingCode?.trim() || null;
  ord.status = payload.status;
  ord.source = payload.source;
  ord.riskScore = riskResult.riskScore;
  ord.estimatedNetProfitPoisha = profitCalc.netProfitPoisha;
  ord.snapTotalSupplierPayablePoisha = snapTotalSupplierPayablePoisha;

  // 5. Update Meta & Call System
  const meta = adminStore.orderMeta[ord.orderNo] ?? {
    orderNo: ord.orderNo,
    callAttempts: 0,
    lastCalledAt: null,
    callStatus: 'pending',
    callStatusNote: '',
    internalStaffNote: '',
    addressOverrideReason: null,
  };

  if (payload.internalStaffNote !== undefined) {
    meta.internalStaffNote = payload.internalStaffNote.trim();
  }
  if (payload.addressOverrideReason !== undefined) {
    meta.addressOverrideReason =
      payload.addressOverrideReason.trim() || null;
  }
  if (payload.callStatus) {
    meta.callStatus = payload.callStatus;
    if (
      payload.callStatus === 'confirmed_yes' &&
      ord.status === 'pending_confirmation'
    ) {
      ord.status = 'confirmed';
    } else if (payload.callStatus === 'cancelled_no') {
      ord.status = 'cancelled';
    }
    if (payload.callStatusNote) {
      meta.callStatusNote = payload.callStatusNote.trim();
    }
  }

  ord.nextBestAction = deriveNextBestAction(ord);
  adminStore.orderMeta[ord.orderNo] = meta;

  // 6. Immutable Audit Log
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ORDER_FULL_DETAILS_EDITED',
    targetType: 'order',
    targetId: ord.orderNo,
    summaryBn: `${ctx.username} কর্তৃক ${ord.orderNo} অর্ডারের বিস্তারিত তথ্য ও ডিসকাউন্ট (৳${Math.round(discountPoisha / 100)}) এডিট করা হয়েছে। মোট: ৳${Math.round(totalPayablePoisha / 100)}, সিওডি: ৳${Math.round(codCollectablePoisha / 100)}।`,
    metadata: {
      prev: prevSnapshot,
      new: {
        discountPoisha,
        deliveryChargePoisha,
        totalPayablePoisha,
        codCollectablePoisha,
        status: ord.status,
        courierProvider: ord.courierProvider,
        trackingCode: ord.trackingCode,
        callStatus: meta.callStatus,
        items: amendedLines,
        paymentMethod: ord.paymentMethod,
        paymentStatus: ord.paymentStatus,
        advancePaidPoisha: ord.advancePaidPoisha,
      },
    },
  });

  writeErpState(erpState);
  if (isPreShipStage) {
    reconcileOrderReservationRecords(ord.orderNo, ctx.username, previousLines);
  }
  writeAdminStore(adminStore);

  return {
    success: true,
    order: sanitizeRecordForRole(
      ord as unknown as Record<string, unknown>,
      ctx.roleSlug
    ) as Partial<OrderGridRowDTO>,
  };
}

/**
 * Safely updates Courier & Geo Dispatch Metadata (PostCode, Pathao City/Zone/Area,
 * StoreName, Weight, SpecialInstruction, BD Post Service Type, Recipient Name/Phone/Address)
 * on pending_confirmation, confirmed, or packed orders WITHOUT mutating locked financial snapshots.
 */
export function updateOrderCourierMeta(
  ctx: ActorSecurityContext,
  input: {
    orderNo: string;
    customerName?: string;
    customerPhone?: string;
    divisionId?: number;
    districtId?: number;
    upazilaId?: number;
    streetAddress?: string;
    landmark?: string;
    postCode?: string;
    postOffice?: string;
    recipientCity?: string;
    recipientZone?: string;
    recipientArea?: string;
    pathaoItemType?: PathaoItemType;
    pathaoStoreName?: string;
    totalWeightGrams?: number;
    specialInstruction?: string;
    bdPostServiceType?: BdPostServiceType;
    bdPostDeclaredValuePoisha?: Poisha;
    courierProvider?: CourierProvider;
    customCourierName?: string | null;
    customTrackingUrl?: string | null;
    autoSyncGeo?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  order?: Partial<OrderGridRowDTO>;
  courierReadiness?: CourierReadinessDTO;
} {
  if (!isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'প্রথম লগইন পাসওয়ার্ড ও 2FA সম্পন্ন না করে কুরিয়ার তথ্য আপডেট করা যাবে না।',
    };
  }
  if (ctx.roleSlug === 'vendor' || !hasModulePermission(ctx, 'orders', 'update')) {
    return {
      success: false,
      errorBn: 'কুরিয়ার ও জিও তথ্য পরিবর্তনের অনুমতি নেই।',
    };
  }

  const erpState = readErpState();
  const adminStore = readAdminStore();
  const ord = erpState.orders.find(
    (o) => o.orderNo.toUpperCase() === input.orderNo.trim().toUpperCase()
  );
  if (!ord) {
    return { success: false, errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।' };
  }

  if (
    ![
      'pending_confirmation',
      'confirmed',
      'packed',
      'shipped',
      'out_for_delivery',
      'delivered',
    ].includes(ord.status)
  ) {
    return {
      success: false,
      errorBn:
        'বাতিল বা রিটার্ন সম্পন্ন অর্ডারে কুরিয়ার ও ঠিকানা তথ্য সংশোধন করা যাবে না।',
    };
  }

  if (input.customerPhone !== undefined) {
    const normPhone = normalizeBdPhone(input.customerPhone);
    if (!normPhone) {
      return {
        success: false,
        errorBn: 'সঠিক ১১ সংখ্যার বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 01712345678)।',
      };
    }
    ord.customerPhone = normPhone;
  }

  if (input.customerName !== undefined && input.customerName.trim().length >= 2) {
    ord.customerName = input.customerName.trim();
  }

  const nextDistrictId = input.districtId ?? ord.districtId;
  const nextUpazilaId = input.upazilaId ?? ord.upazilaId;
  const districtOrUpazilaChanged =
    nextDistrictId !== ord.districtId || nextUpazilaId !== ord.upazilaId;

  if (input.districtId !== undefined) {
    const dist = getDistrictById(input.districtId);
    if (dist) {
      ord.districtId = dist.id;
      ord.districtNameBn = dist.name_bn;
    }
  }
  if (input.upazilaId !== undefined) {
    const upz = getUpazilaById(input.upazilaId);
    if (upz) {
      ord.upazilaId = upz.id;
      ord.upazilaNameBn = upz.name_bn;
    }
  }
  if (input.streetAddress !== undefined) {
    ord.streetAddress = input.streetAddress.trim();
  }
  if (input.landmark !== undefined) {
    ord.landmark = input.landmark.trim();
  }

  const divisionInfo = getDivisionForDistrict(ord.districtId);
  ord.divisionId =
    input.divisionId ?? divisionInfo?.id ?? ord.divisionId;
  ord.divisionNameBn = divisionInfo?.name_bn ?? ord.divisionNameBn;
  ord.divisionNameEn = divisionInfo?.name_en ?? ord.divisionNameEn;

  const normInputPostCode = input.postCode
    ? normalizeDigits(input.postCode).replace(/\D/g, '').slice(0, 4)
    : undefined;
  const forceResync = Boolean(input.autoSyncGeo) || districtOrUpazilaChanged;
  const dirGeo = resolveDirectoryDefaultsForGeo({
    districtId: ord.districtId,
    upazilaId: ord.upazilaId,
    existingPostCode: forceResync ? undefined : normInputPostCode ?? ord.postCode,
    existingArea: forceResync ? undefined : input.recipientArea ?? ord.recipientArea,
    existingPostOffice: forceResync ? undefined : input.postOffice ?? ord.postOffice,
  });
  const resolvedGeo = resolveGeoCourierDefaults({
    districtId: ord.districtId,
    upazilaId: ord.upazilaId,
    streetAddress: ord.streetAddress,
    landmark: ord.landmark,
    existingPostCode: forceResync
      ? dirGeo.postCode
      : normInputPostCode ?? ord.postCode ?? dirGeo.postCode,
    existingCity: forceResync ? undefined : input.recipientCity ?? ord.recipientCity,
    existingZone: forceResync ? undefined : input.recipientZone ?? ord.recipientZone,
    existingArea: forceResync
      ? dirGeo.area
      : input.recipientArea ?? ord.recipientArea ?? dirGeo.area,
  });

  ord.postCode = normInputPostCode || dirGeo.postCode || resolvedGeo.postCode;
  ord.postOffice =
    (input.postOffice !== undefined ? input.postOffice.trim() : '') ||
    dirGeo.postOffice;
  ord.recipientCity =
    (input.recipientCity !== undefined ? input.recipientCity.trim() : '') ||
    resolvedGeo.recipientCity;
  ord.recipientZone =
    (input.recipientZone !== undefined ? input.recipientZone.trim() : '') ||
    resolvedGeo.recipientZone;
  ord.recipientArea =
    (input.recipientArea !== undefined ? input.recipientArea.trim() : '') ||
    dirGeo.area ||
    resolvedGeo.recipientArea;

  if (input.pathaoItemType) {
    ord.pathaoItemType = input.pathaoItemType;
  } else if (!ord.pathaoItemType) {
    ord.pathaoItemType = erpState.siteSettings.pathaoDefaultItemType || 'parcel';
  }

  if (input.pathaoStoreName !== undefined) {
    ord.pathaoStoreName =
      input.pathaoStoreName.trim() ||
      erpState.siteSettings.pathaoDefaultStoreName ||
      'Panchabindu Store';
  } else if (!ord.pathaoStoreName) {
    ord.pathaoStoreName =
      erpState.siteSettings.pathaoDefaultStoreName || 'Panchabindu Store';
  }

  const linesForOrd = erpState.orderLines.filter((l) => l.orderId === ord.id);
  if (input.totalWeightGrams !== undefined && input.totalWeightGrams > 0) {
    ord.totalWeightGrams = Math.round(input.totalWeightGrams);
  } else if (!ord.totalWeightGrams || ord.totalWeightGrams <= 0) {
    ord.totalWeightGrams = computeOrderWeightGrams(
      ord,
      linesForOrd,
      erpState.products
    );
  }

  ord.itemDescSummary = buildOrderItemSummary(ord, linesForOrd).desc;

  if (input.specialInstruction !== undefined) {
    ord.specialInstruction = input.specialInstruction.trim();
  }
  if (input.bdPostServiceType) {
    ord.bdPostServiceType = input.bdPostServiceType;
  } else if (!ord.bdPostServiceType) {
    ord.bdPostServiceType =
      erpState.siteSettings.defaultBdPostServiceType ||
      (ord.codCollectablePoisha > 0 ? 'VPP_PARCEL' : 'REGISTERED_PARCEL');
  }
  if (
    input.bdPostDeclaredValuePoisha !== undefined &&
    input.bdPostDeclaredValuePoisha >= 0
  ) {
    ord.bdPostDeclaredValuePoisha = Math.round(input.bdPostDeclaredValuePoisha);
  } else if (ord.bdPostDeclaredValuePoisha === undefined) {
    ord.bdPostDeclaredValuePoisha = ord.subtotalPoisha;
  }
  if (input.courierProvider) {
    ord.courierProvider = input.courierProvider;
    if (input.courierProvider !== 'manual') {
      ord.customCourierName = null;
    }
  }
  if (input.customCourierName !== undefined) {
    ord.customCourierName =
      ord.courierProvider === 'manual'
        ? input.customCourierName?.trim() || null
        : null;
  }
  if (input.customTrackingUrl !== undefined) {
    const cleanUrl = (input.customTrackingUrl ?? '').trim();
    if (cleanUrl) {
      let validUrl = false;
      let hasCtrl = false;
      for (let i = 0; i < cleanUrl.length; i += 1) {
        const code = cleanUrl.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f) {
          hasCtrl = true;
          break;
        }
      }
      if (!hasCtrl) {
        try {
          const parsedUrl = new URL(cleanUrl);
          validUrl =
            (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') &&
            !parsedUrl.username &&
            !parsedUrl.password;
        } catch {
          validUrl = false;
        }
      }
      if (!validUrl) {
        throw new Error(
          'ট্র্যাকিং লিংক অবশ্যই সঠিক http:// বা https:// URL হতে হবে।'
        );
      }
      ord.customTrackingUrl = cleanUrl;
    } else {
      ord.customTrackingUrl = null;
    }
  }

  const quality = evaluateAddressQuality({
    districtId: ord.districtId,
    upazilaId: ord.upazilaId,
    streetAddress: ord.streetAddress,
    landmark: ord.landmark,
    customerPhone: ord.customerPhone,
  });
  ord.addressQualityScore = quality.score;
  ord.addressFlags = quality.flags;
  ord.nextBestAction = deriveNextBestAction(
    ord,
    erpState.manualBkashSubmissions
  );

  // Sync updated geo defaults to customer profile if customerId is attached
  if (ord.customerId) {
    erpState.customerProfiles = erpState.customerProfiles ?? {};
    erpState.customerProfiles[ord.customerId] = {
      customerId: ord.customerId,
      fullName: ord.customerName,
      phone: ord.customerPhone,
      email: ord.customerEmail ?? null,
      districtId: ord.districtId,
      upazilaId: ord.upazilaId,
      postCode: ord.postCode,
      recipientCity: ord.recipientCity,
      recipientZone: ord.recipientZone,
      recipientArea: ord.recipientArea,
      streetAddress: ord.streetAddress,
      landmark: ord.landmark,
      updatedAt: new Date().toISOString(),
    };
  }

  const courierReadiness = evaluateOrderCourierReadiness({
    order: ord,
    orderLines: linesForOrd,
    products: erpState.products,
    siteSettings: erpState.siteSettings,
  });

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ORDER_COURIER_META_UPDATED',
    targetType: 'order',
    targetId: ord.orderNo,
    summaryBn: `${ctx.username} কর্তৃক ${ord.orderNo} অর্ডারের কুরিয়ার ও জিও তথ্য (${ord.recipientCity} → ${ord.recipientZone}, পোস্ট কোড: ${ord.postCode}, ওজন: ${ord.totalWeightGrams}g) আপডেট করা হয়েছে।`,
    metadata: {
      postCode: ord.postCode,
      recipientCity: ord.recipientCity,
      recipientZone: ord.recipientZone,
      recipientArea: ord.recipientArea,
      pathaoStoreName: ord.pathaoStoreName,
      totalWeightGrams: ord.totalWeightGrams,
      courierProvider: ord.courierProvider,
      isReady: courierReadiness.isReady,
    },
  });

  writeErpState(erpState);
  writeAdminStore(adminStore);

  return {
    success: true,
    order: sanitizeRecordForRole(
      { ...ord, courierReadiness } as unknown as Record<string, unknown>,
      ctx.roleSlug
    ) as Partial<OrderGridRowDTO>,
    courierReadiness,
  };
}

/**
 * Bulk auto-syncs 64-District / 607-Upazila PostCode, Pathao City/Zone/Area,
 * StoreName, and computed Parcel Weight across target orders.
 */
export function autoSyncOrdersCourierGeo(
  ctx: ActorSecurityContext,
  input?: {
    orderNos?: string[];
    overwriteExisting?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  syncedCount: number;
  readyCount: number;
  flaggedCount: number;
} {
  if (!isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'প্রথম লগইন পাসওয়ার্ড ও 2FA সম্পন্ন না করে অটো-সিঙ্ক করা যাবে না।',
      syncedCount: 0,
      readyCount: 0,
      flaggedCount: 0,
    };
  }
  if (ctx.roleSlug === 'vendor' || !hasModulePermission(ctx, 'orders', 'update')) {
    return {
      success: false,
      errorBn: 'কুরিয়ার জিও অটো-সিঙ্ক করার অনুমতি নেই।',
      syncedCount: 0,
      readyCount: 0,
      flaggedCount: 0,
    };
  }

  const erpState = readErpState();
  const adminStore = readAdminStore();
  const filterSet =
    input?.orderNos && input.orderNos.length > 0
      ? new Set(input.orderNos.map((n) => n.trim().toUpperCase()))
      : null;
  const overwrite = Boolean(input?.overwriteExisting);

  let syncedCount = 0;
  let readyCount = 0;
  let flaggedCount = 0;

  for (const ord of erpState.orders) {
    if (filterSet && !filterSet.has(ord.orderNo.toUpperCase())) {
      continue;
    }
    const lines = erpState.orderLines.filter((l) => l.orderId === ord.id);
    const resolved = resolveGeoCourierDefaults({
      districtId: ord.districtId,
      upazilaId: ord.upazilaId,
      streetAddress: ord.streetAddress,
      landmark: ord.landmark,
      existingPostCode: overwrite ? undefined : ord.postCode,
      existingCity: overwrite ? undefined : ord.recipientCity,
      existingZone: overwrite ? undefined : ord.recipientZone,
      existingArea: overwrite ? undefined : ord.recipientArea,
    });

    ord.postCode = resolved.postCode;
    ord.recipientCity = resolved.recipientCity;
    ord.recipientZone = resolved.recipientZone;
    ord.recipientArea = resolved.recipientArea;
    ord.pathaoItemType =
      ord.pathaoItemType ||
      erpState.siteSettings.pathaoDefaultItemType ||
      'parcel';
    ord.pathaoStoreName =
      ord.pathaoStoreName?.trim() ||
      erpState.siteSettings.pathaoDefaultStoreName ||
      'Panchabindu Store';
    ord.totalWeightGrams = computeOrderWeightGrams(
      ord,
      lines,
      erpState.products
    );
    ord.itemDescSummary = buildOrderItemSummary(ord, lines).desc;
    ord.bdPostServiceType =
      ord.bdPostServiceType ||
      erpState.siteSettings.defaultBdPostServiceType ||
      (ord.codCollectablePoisha > 0 ? 'VPP_PARCEL' : 'REGISTERED_PARCEL');
    ord.bdPostDeclaredValuePoisha =
      ord.bdPostDeclaredValuePoisha ?? ord.subtotalPoisha;

    const readiness = evaluateOrderCourierReadiness({
      order: ord,
      orderLines: lines,
      products: erpState.products,
      siteSettings: erpState.siteSettings,
    });
    if (readiness.isReady) {
      readyCount += 1;
    } else {
      flaggedCount += 1;
    }
    syncedCount += 1;
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ORDERS_GEO_AUTO_SYNCED',
    targetType: 'order',
    targetId: 'BULK_GEO_SYNC',
    summaryBn: `${ctx.username} কর্তৃক ${syncedCount}টি অর্ডারে কুরিয়ার জিও (জেলা/উপজেলা → পোস্ট কোড, Pathao City/Zone/Area ও ওজন) অটো-সিঙ্ক সম্পন্ন হয়েছে (রেডি: ${readyCount}, ফ্ল্যাগড: ${flaggedCount})।`,
    metadata: { syncedCount, readyCount, flaggedCount, overwrite },
  });

  writeErpState(erpState);
  writeAdminStore(adminStore);

  return {
    success: true,
    syncedCount,
    readyCount,
    flaggedCount,
  };
}

/**
 * Module P: Super Admin Creates New Staff/Vendor User (One-Time Temporary Password)
 */
export function createAdminUserBySuperAdmin(
  ctx: ActorSecurityContext,
  input: {
    username: string;
    email: string;
    phone?: string | null;
    displayNameBn: string;
    displayNameEn: string;
    roleSlug: SystemRoleSlug;
    vendorId?: string | null;
    maxDiscountBp?: number;
    initialPassword?: string;
    mustChangePassword?: boolean;
    require2fa?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  user?: SanitizedAdminUserDTO;
  oneTimeTempPassword?: string;
  passwordSet?: boolean;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন নতুন ইউজার তৈরি করতে পারবেন।',
    };
  }

  if (!APPROVED_SYSTEM_ROLES.includes(input.roleSlug)) {
    return {
      success: false,
      errorBn:
        'অনুমোদিত ৪টি সিস্টেম রোল (super_admin, vendor, marketing_manager, packaging_manager) ব্যতীত অন্য কোনো রোল অনুমোদিত নয়।',
    };
  }

  const cleanUsername = input.username
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  if (cleanUsername.length < 3) {
    return {
      success: false,
      errorBn: 'ইউজারনেম কমপক্ষে ৩ অক্ষরের (ইংরেজি ছোট হাতের অক্ষর/সংখ্যা) হতে হবে।',
    };
  }

  const store = readAdminStore();
  if (store.users.some((u) => u.username === cleanUsername)) {
    return {
      success: false,
      errorBn: 'এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হয়েছে।',
    };
  }

  // Email is the recovery channel, so it is mandatory (and unique) for every account.
  const cleanEmail = normalizeEmail(input.email);
  if (!cleanEmail) {
    return {
      success: false,
      errorBn: 'বৈধ ইমেইল ঠিকানা আবশ্যক — পাসওয়ার্ড রিসেট লিংক এই ঠিকানাতেই যাবে।',
    };
  }
  if (store.users.some((u) => normalizeEmail(u.email) === cleanEmail)) {
    return { success: false, errorBn: 'এই ইমেইল ঠিকানাটি অন্য ইউজারের সাথে যুক্ত।' };
  }
  const rawPhone = input.phone === undefined || input.phone === null ? '' : String(input.phone).trim();
  const cleanPhone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !cleanPhone) {
    return { success: false, errorBn: 'মোবাইল নম্বরটি সঠিক নয় (উদাহরণ: 01711002233)।' };
  }
  if (cleanPhone && store.users.some((u) => normalizePhone(u.phone) === cleanPhone)) {
    return { success: false, errorBn: 'এই মোবাইল নম্বরটি অন্য ইউজারের সাথে যুক্ত।' };
  }

  if (input.roleSlug === 'vendor' && !input.vendorId) return { success: false, errorBn: 'ভেন্ডরের পরিচয় আবশ্যক।' };

  const hasCustomPassword = typeof input.initialPassword === 'string' && input.initialPassword.length > 0;
  if (hasCustomPassword && (input.initialPassword!.trim().length < 8 || input.initialPassword!.length > 128)) {
    return {
      success: false,
      errorBn: 'পাসওয়ার্ড কমপক্ষে ৮ থেকে ১২৮ অক্ষরের হতে হবে।',
    };
  }

  const roleDef = store.roles.find((r) => r.roleSlug === input.roleSlug);
  const oneTimeTempPassword = hasCustomPassword
    ? input.initialPassword!
    : `Tmp#${crypto.randomBytes(24).toString('base64url')}`;
  const mustChangePassword = hasCustomPassword ? Boolean(input.mustChangePassword) : true;
  const require2fa =
    input.require2fa !== undefined
      ? Boolean(input.require2fa)
      : Boolean(roleDef?.require2fa) || !isLocalSandboxTwoFactorDisabled();
  const uniqueTotpSecret = generateUniqueTotpSecret();
  const newUser: AdminUserAccount = {
    userId: `usr-${crypto.randomUUID()}`,
    username: cleanUsername,
    email: cleanEmail,
    phone: cleanPhone,
    internalEmailAlias: `${cleanUsername}@internal.bongoconsign.local`,
    displayNameBn: input.displayNameBn.trim(),
    displayNameEn: input.displayNameEn.trim() || input.displayNameBn.trim(),
    roleSlug: input.roleSlug,
    vendorId:
      input.roleSlug === 'vendor'
        ? input.vendorId!
        : null,
    passwordHash: hashPassword(oneTimeTempPassword),
    temporaryPasswordExpiresAt: hasCustomPassword
      ? null
      : new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    mustChangePassword,
    totpEnrolled: false,
    require2fa,
    totpSecretEncrypted: encryptSecretAtRest(uniqueTotpSecret),
    lastUsedTotpStep: null,
    backupCodeHashes: generateRecoveryBackupCodes(6).codeHashes,
    maxDiscountBp: input.maxDiscountBp ?? roleDef?.maxDiscountBp ?? 0,
    maskCustomerPiiForVendor:
      input.roleSlug === 'vendor' ? (roleDef?.maskCustomerPiiForVendor ?? true) : false,
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntilIso: null,
    lastLoginAt: null,
    createdAt: new Date().toISOString(),
  };

  store.users.push(newUser);
  appendImmutableAuditLog(store, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'USER_CREATED_WITH_FIRST_LOGIN_GATE',
    targetType: 'user',
    targetId: newUser.userId,
    summaryBn: `সুপার অ্যাডমিন নতুন ইউজার @${newUser.username} (${newUser.roleSlug}) তৈরি করেছেন।`,
    metadata: { roleSlug: newUser.roleSlug, require2fa: newUser.require2fa, customPasswordSet: hasCustomPassword },
  });

  writeAdminStore(store);
  return {
    success: true,
    user: sanitizeUserAccount(newUser),
    ...(hasCustomPassword ? { passwordSet: true } : { oneTimeTempPassword }),
  };
}

/**
 * Super Admin Updates User Name, Role, Vendor Link, Discount Cap, 2FA Policy, or Active/Lock Status
 */
export function updateAdminUserBySuperAdmin(
  ctx: ActorSecurityContext,
  input: {
    targetUserId: string;
    email?: string;
    phone?: string | null;
    displayNameBn?: string;
    displayNameEn?: string;
    roleSlug?: SystemRoleSlug;
    vendorId?: string | null;
    maxDiscountBp?: number;
    maskCustomerPiiForVendor?: boolean;
    require2fa?: boolean;
    isActive?: boolean;
    unlockAccount?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  user?: SanitizedAdminUserDTO;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ইউজারের তথ্য ও অনুমতি পরিবর্তন করতে পারবেন।',
    };
  }

  const store = readAdminStore();
  const target = store.users.find((u) => u.userId === input.targetUserId);
  if (!target) {
    return { success: false, errorBn: 'টার্গেট ইউজার পাওয়া যায়নি।' };
  }

  if (input.roleSlug !== undefined && !APPROVED_SYSTEM_ROLES.includes(input.roleSlug)) {
    return {
      success: false,
      errorBn: 'অনুমোদিত ৪টি সিস্টেম রোল ব্যতীত অন্য কোনো রোল অনুমোদিত নয়।',
    };
  }

  const nextRole = input.roleSlug ?? target.roleSlug;
  const nextIsActive = input.isActive !== undefined ? input.isActive : target.isActive;
  const nextVendorId =
    nextRole === 'vendor'
      ? input.vendorId !== undefined
        ? input.vendorId
        : target.vendorId
      : null;

  if (nextRole === 'vendor' && !nextVendorId) {
    return { success: false, errorBn: 'ভেন্ডর রোলের জন্য ভেন্ডর প্রোফাইল নির্বাচন আবশ্যক।' };
  }

  if (target.userId === ctx.userId && nextIsActive === false) {
    return { success: false, errorBn: 'নিজের সক্রিয় সুপার অ্যাডমিন অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না।' };
  }

  if (target.userId === ctx.userId && nextRole !== 'super_admin') {
    return { success: false, errorBn: 'নিজের সুপার অ্যাডমিন রোল পরিবর্তন করা যাবে না।' };
  }

  if (target.roleSlug === 'super_admin' && (nextRole !== 'super_admin' || !nextIsActive)) {
    const otherActiveSuperAdmins = store.users.filter(
      (u) => u.userId !== target.userId && u.roleSlug === 'super_admin' && u.isActive
    ).length;
    if (otherActiveSuperAdmins === 0) {
      return {
        success: false,
        errorBn: 'সিস্টেমে অন্তত একজন সক্রিয় সুপার অ্যাডমিন থাকতে হবে।',
      };
    }
  }

  if (input.email !== undefined) {
    const cleanEmail = normalizeEmail(input.email);
    if (!cleanEmail) {
      return { success: false, errorBn: 'বৈধ ইমেইল ঠিকানা আবশ্যক — এই ঠিকানাতেই পাসওয়ার্ড রিসেট যাবে।' };
    }
    if (store.users.some((u) => u.userId !== target.userId && normalizeEmail(u.email) === cleanEmail)) {
      return { success: false, errorBn: 'এই ইমেইল ঠিকানাটি অন্য ইউজারের সাথে যুক্ত।' };
    }
    if (normalizeEmail(target.email) !== cleanEmail) {
      target.email = cleanEmail;
      // The recovery mailbox changed: existing sessions must re-authenticate.
      revokeAllUserSessions(target.userId);
    }
  }
  if (input.phone !== undefined) {
    const rawPhone = input.phone === null ? '' : String(input.phone).trim();
    const cleanPhone = rawPhone ? normalizePhone(rawPhone) : null;
    if (rawPhone && !cleanPhone) {
      return { success: false, errorBn: 'মোবাইল নম্বরটি সঠিক নয় (উদাহরণ: 01711002233)।' };
    }
    if (cleanPhone && store.users.some((u) => u.userId !== target.userId && normalizePhone(u.phone) === cleanPhone)) {
      return { success: false, errorBn: 'এই মোবাইল নম্বরটি অন্য ইউজারের সাথে যুক্ত।' };
    }
    target.phone = cleanPhone;
  }

  if (input.displayNameBn !== undefined) {
    const bn = input.displayNameBn.trim();
    if (bn.length < 2) {
      return { success: false, errorBn: 'ইউজারের নাম কমপক্ষে ২ অক্ষরের হতে হবে।' };
    }
    target.displayNameBn = bn;
    if (input.displayNameEn === undefined && !target.displayNameEn.trim()) {
      target.displayNameEn = bn;
    }
  }
  if (input.displayNameEn !== undefined) {
    const en = input.displayNameEn.trim();
    if (en.length >= 2) {
      target.displayNameEn = en;
    } else if (target.displayNameBn) {
      target.displayNameEn = target.displayNameBn;
    }
  }

  const roleChanged = target.roleSlug !== nextRole;
  const deactivated = target.isActive && !nextIsActive;
  const require2faNewlyEnforced = input.require2fa === true && !target.require2fa && !target.totpEnrolled;

  target.roleSlug = nextRole;
  target.vendorId = nextVendorId ?? null;
  target.isActive = nextIsActive;

  if (input.maxDiscountBp !== undefined) {
    target.maxDiscountBp = Math.max(0, Math.min(5000, Math.round(input.maxDiscountBp)));
  }
  if (input.maskCustomerPiiForVendor !== undefined) {
    target.maskCustomerPiiForVendor = input.maskCustomerPiiForVendor;
  } else if (roleChanged) {
    target.maskCustomerPiiForVendor = nextRole === 'vendor';
  }
  if (input.require2fa !== undefined) {
    target.require2fa = input.require2fa;
    if (!input.require2fa) {
      target.pendingTotpSecretEncrypted = null;
      target.pendingTotpExpiresAt = null;
    }
  }
  if (input.unlockAccount) {
    target.failedLoginAttempts = 0;
    target.lockedUntilIso = null;
    target.temporaryPasswordExpiresAt = null;
  }

  if (roleChanged || deactivated || require2faNewlyEnforced) {
    revokeAllUserSessions(target.userId);
  }

  appendImmutableAuditLog(store, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_USER_PROFILE_UPDATED',
    targetType: 'user',
    targetId: target.userId,
    summaryBn: `সুপার অ্যাডমিন @${target.username}-এর নাম, রোল (${target.roleSlug}) ও সেটিংস আপডেট করেছেন।`,
    metadata: {
      roleSlug: target.roleSlug,
      vendorId: target.vendorId,
      maxDiscountBp: target.maxDiscountBp,
      require2fa: target.require2fa,
      isActive: target.isActive,
    },
  });

  writeAdminStore(store);
  return {
    success: true,
    user: sanitizeUserAccount(target),
  };
}

/** Self-service security & profile changes are bound to the authenticated account, never a supplied user ID. */
export function updateOwnSecurity(userId: string, input: {
  action: 'start_mfa' | 'enable_mfa' | 'disable_mfa' | 'change_password' | 'update_profile';
  currentPassword?: string;
  totpCode?: string;
  newPassword?: string;
  displayNameBn?: string;
  displayNameEn?: string;
  email?: string;
  phone?: string | null;
  rotate?: boolean;
  skipPasswordCheck?: boolean;
}): {
  success: boolean;
  errorBn?: string;
  setupUri?: string;
  manualSecret?: string;
  recoveryBackupCodes?: string[];
  sessionRevoked?: boolean;
  twoFactorActive?: boolean;
  user?: SanitizedAdminUserDTO;
} {
  const store = readAdminStore();
  const user = store.users.find(u => u.userId === userId && u.isActive);
  const canBypassUnsetGate = Boolean(input.skipPasswordCheck) && isAuthBypassEnabled();
  if (!user || (!canBypassUnsetGate && user.mustChangePassword && input.action !== 'change_password')) {
    return { success: false, errorBn: 'অ্যাকাউন্ট যাচাই করা যায়নি।' };
  }
  if (user.lockedUntilIso && Date.parse(user.lockedUntilIso) > Date.now()) return { success: false, errorBn: 'অ্যাকাউন্ট সাময়িকভাবে লক আছে।' };

  if (input.action === 'update_profile') {
    const cleanBn = (input.displayNameBn ?? '').trim();
    const cleanEn = (input.displayNameEn ?? '').trim();
    if (cleanBn.length < 2 || cleanBn.length > 120) {
      return { success: false, errorBn: 'প্রদর্শিত নাম কমপক্ষে ২ অক্ষরের হতে হবে।' };
    }
    if (input.email !== undefined) {
      const rawEmail = input.email.trim();
      if (rawEmail) {
        const cleanEmail = normalizeEmail(rawEmail);
        if (!cleanEmail) {
          return { success: false, errorBn: 'বৈধ ইমেইল ঠিকানা দিন (যেমন: name@example.com)।' };
        }
        if (store.users.some((u) => u.userId !== user.userId && normalizeEmail(u.email) === cleanEmail)) {
          return { success: false, errorBn: 'এই ইমেইল ঠিকানাটি অন্য ইউজারের সাথে যুক্ত।' };
        }
        user.email = cleanEmail;
      }
    }
    if (input.phone !== undefined) {
      const rawPhone = input.phone === null ? '' : String(input.phone).trim();
      const cleanPhone = rawPhone ? normalizePhone(rawPhone) : null;
      if (rawPhone && !cleanPhone) {
        return { success: false, errorBn: 'মোবাইল নম্বরটি সঠিক নয় (উদাহরণ: 01711002233)।' };
      }
      if (cleanPhone && store.users.some((u) => u.userId !== user.userId && normalizePhone(u.phone) === cleanPhone)) {
        return { success: false, errorBn: 'এই মোবাইল নম্বরটি অন্য ইউজারের সাথে যুক্ত।' };
      }
      user.phone = cleanPhone;
    }
    user.displayNameBn = cleanBn;
    user.displayNameEn = cleanEn.length >= 2 ? cleanEn : cleanBn;
    appendImmutableAuditLog(store, {
      actorUserId: user.userId,
      actorUsername: user.username,
      actorRole: user.roleSlug,
      actionCode: 'SELF_PROFILE_UPDATED',
      targetType: 'user',
      targetId: user.userId,
      summaryBn: `@${user.username} নিজের প্রোফাইল তথ্য আপডেট করেছেন।`,
      metadata: { emailUpdated: input.email !== undefined, phoneUpdated: input.phone !== undefined },
    });
    writeAdminStore(store);
    return { success: true, user: sanitizeUserAccount(user) };
  }

  const fail = (errorBn: string) => {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= 5) user.lockedUntilIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    writeAdminStore(store);
    return { success: false, errorBn };
  };
  const mustCheckPassword = input.action === 'change_password' || !canBypassUnsetGate;
  if (mustCheckPassword && !verifyPassword(input.currentPassword ?? '', user.passwordHash)) {
    return fail('বর্তমান পাসওয়ার্ড সঠিক নয়।');
  }
  if (input.action === 'start_mfa') {
    if (user.require2fa && user.totpEnrolled && !input.rotate) {
      return { success: false, errorBn: '2FA ইতিমধ্যে চালু আছে।' };
    }
    const secret = generateUniqueTotpSecret();
    user.pendingTotpSecretEncrypted = encryptSecretAtRest(secret);
    user.pendingTotpExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    user.failedLoginAttempts = 0; user.lockedUntilIso = null;
    appendImmutableAuditLog(store, { actorUserId: user.userId, actorUsername: user.username, actorRole: user.roleSlug, actionCode: 'MFA_ENROLLMENT_STARTED', targetType: 'user', targetId: user.userId, summaryBn: 'ব্যবহারকারী 2FA সেটআপ শুরু করেছেন।', metadata: { rotate: Boolean(input.rotate) } });
    writeAdminStore(store);
    return { success: true, setupUri: buildTotpSetupUri(user.username, secret), manualSecret: secret };
  }
  if (input.action === 'enable_mfa') {
    if (!user.pendingTotpSecretEncrypted || !user.pendingTotpExpiresAt || Date.parse(user.pendingTotpExpiresAt) <= Date.now()) {
      return { success: false, errorBn: '2FA সেটআপের মেয়াদ শেষ; আবার শুরু করুন।' };
    }
    const check = verifyTotpWithReplayGuard({ base32Secret: decryptSecretAtRest(user.pendingTotpSecretEncrypted), token: input.totpCode ?? '' });
    if (!check.valid || check.matchedStep === undefined) return fail('সঠিক অথেনটিকেটর কোড দিন।');
    const recovery = generateRecoveryBackupCodes(8);
    user.totpSecretEncrypted = user.pendingTotpSecretEncrypted; user.pendingTotpSecretEncrypted = null; user.pendingTotpExpiresAt = null;
    user.require2fa = true; user.totpEnrolled = true; user.lastUsedTotpStep = check.matchedStep; user.backupCodeHashes = recovery.codeHashes;
    user.failedLoginAttempts = 0; user.lockedUntilIso = null;
    appendImmutableAuditLog(store, { actorUserId: user.userId, actorUsername: user.username, actorRole: user.roleSlug, actionCode: 'MFA_ENABLED', targetType: 'user', targetId: user.userId, summaryBn: 'ব্যবহারকারী 2FA চালু করেছেন।', metadata: {} });
    writeAdminStore(store); revokeAllUserSessions(user.userId);
    return { success: true, recoveryBackupCodes: recovery.plainCodes, sessionRevoked: true, twoFactorActive: true };
  }
  if (input.action === 'disable_mfa' && (!user.require2fa || !user.totpEnrolled)) return { success: false, errorBn: '2FA চালু নেই।' };
  if (user.require2fa && user.totpEnrolled) {
    const check = verifyTotpWithReplayGuard({ base32Secret: decryptSecretAtRest(user.totpSecretEncrypted), token: input.totpCode ?? '', lastUsedStep: user.lastUsedTotpStep, backupCodeHashes: input.action === 'disable_mfa' ? [] : user.backupCodeHashes });
    if (!check.valid) return fail(check.reasonBn ?? 'সঠিক অথেনটিকেটর কোড দিন।');
    if (check.usedBackupCodeHash) user.backupCodeHashes = (user.backupCodeHashes ?? []).filter(h => h !== check.usedBackupCodeHash);
    else user.lastUsedTotpStep = check.matchedStep ?? user.lastUsedTotpStep;
  }
  if (input.action === 'change_password') {
    if (!input.newPassword || input.newPassword.trim().length < 8 || input.newPassword.length > 128 || input.newPassword === input.currentPassword) return { success: false, errorBn: 'ভিন্ন নতুন পাসওয়ার্ড অন্তত ৮ অক্ষরের হতে হবে।' };
    user.passwordHash = hashPassword(input.newPassword);
    user.mustChangePassword = false;
    user.temporaryPasswordExpiresAt = null;
  } else {
    user.require2fa = false; user.totpEnrolled = false; user.backupCodeHashes = []; user.lastUsedTotpStep = null;
    user.pendingTotpSecretEncrypted = null; user.pendingTotpExpiresAt = null;
  }
  user.failedLoginAttempts = 0; user.lockedUntilIso = null;
  appendImmutableAuditLog(store, { actorUserId: user.userId, actorUsername: user.username, actorRole: user.roleSlug, actionCode: input.action === 'change_password' ? 'SELF_PASSWORD_CHANGED' : 'MFA_DISABLED', targetType: 'user', targetId: user.userId, summaryBn: input.action === 'change_password' ? 'ব্যবহারকারী পাসওয়ার্ড পরিবর্তন করেছেন।' : 'ব্যবহারকারী 2FA বন্ধ করেছেন।', metadata: {} });
  writeAdminStore(store); revokeAllUserSessions(user.userId);
  return { success: true, sessionRevoked: true, twoFactorActive: Boolean(user.require2fa && user.totpEnrolled) };
}

/**
 * Module P: Super Admin Sets/Resets User Password, 2FA, Active Status or Unlocks Account.
 * Enforces replay-guarded TOTP re-auth whenever the acting Super Admin has 2FA enrolled/required.
 */
export function adminResetUserSecurity(
  ctx: ActorSecurityContext,
  input: {
    targetUserId: string;
    action: 'reset_password' | 'set_password' | 'reset_2fa' | 'toggle_active' | 'unlock_account';
    adminTotpCode?: string;
    newPassword?: string;
    mustChangePassword?: boolean;
    timestampMs?: number;
  }
): {
  success: boolean;
  errorBn?: string;
  oneTimeTempPassword?: string;
  passwordSet?: boolean;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন এই সিকিউরিটি অ্যাকশন নিতে পারবেন।',
    };
  }

  const preStore = readAdminStore();
  const actorUser = preStore.users.find((u) => u.userId === ctx.userId && u.isActive);
  if (!actorUser) {
    return { success: false, errorBn: 'অ্যাডমিন অ্যাকাউন্ট সক্রিয় নয়।' };
  }

  const suppliedTotp = (input.adminTotpCode ?? '').trim();
  const mustVerifyTotp = (actorUser.require2fa && actorUser.totpEnrolled) || suppliedTotp.length > 0;
  if (mustVerifyTotp) {
    const adminTotpCheck = verifyAdminActorTotp(ctx.userId, suppliedTotp, {
      enforceReplayGuard: true,
      timestampMs: input.timestampMs,
    });
    if (!adminTotpCheck.valid) {
      return {
        success: false,
        errorBn:
          adminTotpCheck.reasonBn ??
          'অ্যাডমিন TOTP 2FA রি-অথেনটিকেশন কোড সঠিক নয়।',
      };
    }
  }

  const store = readAdminStore();
  const target = store.users.find((u) => u.userId === input.targetUserId);
  if (!target) {
    return { success: false, errorBn: 'টার্গেট ইউজার পাওয়া যায়নি।' };
  }

  if (input.action === 'toggle_active') {
    if (target.userId === ctx.userId && target.isActive) {
      return { success: false, errorBn: 'নিজের সক্রিয় সুপার অ্যাডমিন অ্যাকাউন্ট বন্ধ করা যাবে না।' };
    }
    if (target.roleSlug === 'super_admin' && target.isActive) {
      const otherActive = store.users.filter(
        (u) => u.userId !== target.userId && u.roleSlug === 'super_admin' && u.isActive
      ).length;
      if (otherActive === 0) {
        return { success: false, errorBn: 'সিস্টেমে অন্তত একজন সক্রিয় সুপার অ্যাডমিন থাকতে হবে।' };
      }
    }
  }

  let tempPass: string | undefined;
  let passwordSet = false;
  if (input.action === 'reset_password') {
    tempPass = `Rst#${crypto.randomBytes(24).toString('base64url')}`;
    target.passwordHash = hashPassword(tempPass);
    target.temporaryPasswordExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    target.mustChangePassword = true;
    target.failedLoginAttempts = 0;
    target.lockedUntilIso = null;
  } else if (input.action === 'set_password') {
    const nextPass = input.newPassword ?? '';
    if (nextPass.trim().length < 8 || nextPass.length > 128) {
      return {
        success: false,
        errorBn: 'নতুন পাসওয়ার্ড কমপক্ষে ৮ থেকে ১২৮ অক্ষরের হতে হবে।',
      };
    }
    target.passwordHash = hashPassword(nextPass);
    target.temporaryPasswordExpiresAt = null;
    target.mustChangePassword = Boolean(input.mustChangePassword);
    target.failedLoginAttempts = 0;
    target.lockedUntilIso = null;
    passwordSet = true;
  } else if (input.action === 'reset_2fa') {
    target.totpEnrolled = false;
    target.pendingTotpSecretEncrypted = null;
    target.pendingTotpExpiresAt = null;
    target.backupCodeHashes = [];
    target.totpSecretEncrypted = encryptSecretAtRest(generateUniqueTotpSecret());
    target.lastUsedTotpStep = null;
  } else if (input.action === 'toggle_active') {
    target.isActive = !target.isActive;
  } else if (input.action === 'unlock_account') {
    target.failedLoginAttempts = 0;
    target.lockedUntilIso = null;
    target.temporaryPasswordExpiresAt = null;
  }

  if (input.action !== 'unlock_account') {
    // Revoke all active sessions of the target user when credentials/2FA/active status changes
    revokeAllUserSessions(target.userId);
  }

  appendImmutableAuditLog(store, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: `ADMIN_USER_${input.action.toUpperCase()}`,
    targetType: 'user',
    targetId: target.userId,
    summaryBn: `সুপার অ্যাডমিন @${target.username}-এর ওপর ${input.action} সম্পন্ন করেছেন।`,
    metadata: { action: input.action },
  });

  writeAdminStore(store);
  return {
    success: true,
    oneTimeTempPassword: tempPass,
    passwordSet: passwordSet || undefined,
  };
}

/**
 * Roles & Permissions: Update 4 Approved System Roles & Granular 18-Module Permission Matrix
 */
export function upsertCustomRolePermissionMatrix(
  ctx: ActorSecurityContext,
  input: {
    roleSlug: string;
    nameBn: string;
    nameEn: string;
    maxDiscountBp: number;
    maskCustomerPiiForVendor: boolean;
    require2fa?: boolean;
    moduleUpdates?: Array<{
      moduleKey: PermissionModuleKey;
      canRead: boolean;
      canCreate: boolean;
      canUpdate: boolean;
      canDelete: boolean;
    }>;
  }
): {
  success: boolean;
  errorBn?: string;
  role?: RoleDefinitionRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন রোল ও পারমিশন ম্যাট্রিক্স পরিবর্তন করতে পারবেন।',
    };
  }

  const cleanSlug = input.roleSlug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '') as SystemRoleSlug;
  if (!APPROVED_SYSTEM_ROLES.includes(cleanSlug)) {
    return {
      success: false,
      errorBn:
        'অনুমোদিত ৪টি সিস্টেম রোল (super_admin, vendor, marketing_manager, packaging_manager) ব্যতীত নতুন কোনো ৫ম রোল তৈরি নিষিদ্ধ।',
    };
  }

  const store = readAdminStore();
  const role = store.roles.find((r) => r.roleSlug === cleanSlug);

  if (!role) {
    return {
      success: false,
      errorBn: 'সিস্টেম রোল পাওয়া যায়নি।',
    };
  }

  role.nameBn = input.nameBn.trim() || role.nameBn;
  role.nameEn = input.nameEn.trim() || role.nameEn;
  role.maxDiscountBp = Math.max(0, Math.min(5000, Math.round(input.maxDiscountBp)));
  role.maskCustomerPiiForVendor = input.maskCustomerPiiForVendor;
  if (input.require2fa !== undefined) {
    role.require2fa = input.require2fa;
  }
  if (cleanSlug === 'vendor') {
    for (const u of store.users) {
      if (u.roleSlug === 'vendor') {
        u.maskCustomerPiiForVendor = input.maskCustomerPiiForVendor;
      }
    }
  }

  if (input.moduleUpdates) {
    for (const upd of input.moduleUpdates) {
      if (!ALL_MODULES.includes(upd.moduleKey)) continue;
      const existing = role.permissions[upd.moduleKey];
      const isImmutableDelete = upd.moduleKey === 'audit_logs' || upd.moduleKey === 'vendor_ledger';
      const lockSuperAdminRbac = cleanSlug === 'super_admin' && upd.moduleKey === 'users_security';
      role.permissions[upd.moduleKey] = {
        moduleKey: upd.moduleKey,
        allowedFields: existing?.allowedFields ?? ['*'],
        hiddenFields: existing?.hiddenFields ?? [],
        maskedFields: existing?.maskedFields ?? [],
        canRead: lockSuperAdminRbac ? true : upd.canRead,
        canCreate: upd.canCreate,
        canUpdate: lockSuperAdminRbac ? true : upd.canUpdate,
        canDelete: isImmutableDelete ? false : upd.canDelete,
      };
    }
  }

  appendImmutableAuditLog(store, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ROLE_PERMISSION_MATRIX_UPDATED',
    targetType: 'role',
    targetId: role.roleSlug,
    summaryBn: `সুপার অ্যাডমিন "${role.nameBn}" রোলের পারমিশন ম্যাট্রিক্স আপডেট করেছেন।`,
    metadata: {
      maxDiscountBp: role.maxDiscountBp,
      require2fa: role.require2fa,
      maskCustomerPiiForVendor: role.maskCustomerPiiForVendor,
      updatedModules: input.moduleUpdates?.length ?? 0,
    },
  });

  writeAdminStore(store);
  return { success: true, role };
}

// ============================================================================
// SELF-SERVICE PASSWORD RECOVERY (email based)
// ============================================================================

/** Every active account that can receive a recovery email, matched case-insensitively. */
export function findAdminUserByEmail(email: string): AdminUserAccount | null {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;
  const store = readAdminStore();
  return store.users.find((u) => normalizeEmail(u.email) === cleanEmail) ?? null;
}

/** Accounts that still have no recovery mailbox (legacy seeds). Surfaced in the admin panel. */
export function listAdminUsersMissingEmail(): SanitizedAdminUserDTO[] {
  return readAdminStore()
    .users.filter((u) => normalizeEmail(u.email) === null)
    .map((u) => sanitizeUserAccount(u));
}

/**
 * Applies a recovered password to the account that owns `email`. Used only after the
 * Supabase recovery token was verified, so no current password is required — instead every
 * live session is revoked and the account is unlocked.
 */
export function setAdminPasswordByEmail(
  email: string,
  newPassword: string
): { success: boolean; errorBn?: string; userId?: string; roleSlug?: SystemRoleSlug } {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return { success: false, errorBn: 'ইমেইল ঠিকানা সঠিক নয়।' };
  if (typeof newPassword !== 'string' || newPassword.trim().length < 8 || newPassword.length > 128) {
    return { success: false, errorBn: 'নতুন পাসওয়ার্ড কমপক্ষে ৮ থেকে ১২৮ অক্ষরের হতে হবে।' };
  }

  const store = readAdminStore();
  const target = store.users.find((u) => normalizeEmail(u.email) === cleanEmail);
  if (!target || !target.isActive) {
    return { success: false, errorBn: 'এই ইমেইলের সাথে যুক্ত কোনো সক্রিয় অ্যাকাউন্ট পাওয়া যায়নি।' };
  }

  target.passwordHash = hashPassword(newPassword);
  target.mustChangePassword = false;
  target.temporaryPasswordExpiresAt = null;
  target.failedLoginAttempts = 0;
  target.lockedUntilIso = null;

  revokeAllUserSessions(target.userId);
  appendImmutableAuditLog(store, {
    actorUserId: 'system:password-reset',
    actorUsername: 'system',
    actorRole: 'super_admin',
    actionCode: 'PASSWORD_RESET_VIA_EMAIL',
    targetType: 'user',
    targetId: target.userId,
    summaryBn: `ইমেইল যাচাইয়ের পর @${target.username} এর পাসওয়ার্ড রিসেট হয়েছে; সব সেশন বাতিল হয়েছে।`,
    metadata: { roleSlug: target.roleSlug, via: 'supabase_recovery' },
  });
  writeAdminStore(store);

  return { success: true, userId: target.userId, roleSlug: target.roleSlug };
}
