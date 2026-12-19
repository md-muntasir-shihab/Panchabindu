'use client';

import * as React from 'react';
import {
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { roleDisplayName } from '@/lib/admin/role-display';
import type {
  ImmutableAuditLogRecord,
  RoleDefinitionRecord,
  SanitizedAdminUserDTO,
} from '@/lib/admin/phase4a-service';
import type {
  ModulePermissionRule,
  PermissionModuleKey,
  SystemRoleSlug,
} from '@/types/permissions';
import { PasswordStrengthChecklist } from '@/components/security/password-strength-checklist';
import {
  PASSWORD_MIN_LENGTH,
  suggestStrongPassword,
  validateStrongPassword,
} from '@/lib/security/password-policy';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { Badge, Button, Card, EmptyState, Input } from '../ui/primitives';

export interface CreatedTempCredentialState {
  username: string;
  tempPassword: string;
  roleSlug: string;
}

export interface SecurityResetTarget {
  userId: string;
  username: string;
  roleSlug: SystemRoleSlug;
  action: 'reset_password' | 'set_password' | 'reset_2fa' | 'toggle_active' | 'unlock_account';
}

export interface UsersRbacPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  personalSecurity: React.ReactNode;
  currentUserId?: string;
  currentUserRequiresTotp?: boolean;
  activeRole?: RoleDefinitionRecord;
  users: SanitizedAdminUserDTO[];
  roles: RoleDefinitionRecord[];
  auditLogs: ImmutableAuditLogRecord[];
  createdTempCredentials: CreatedTempCredentialState | null;
  onCreatedTempCredentialsChange: (next: CreatedTempCredentialState | null) => void;
  onOpenSecurityReset: (target: SecurityResetTarget) => void;
  onActionFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
  onRefreshWorkspace: () => Promise<void>;
}

const MODULE_META: Array<{
  key: PermissionModuleKey;
  labelBn: string;
  labelEn: string;
  immutableDelete?: boolean;
}> = [
  { key: 'today_screen', labelBn: 'টুডে ড্যাশবোর্ড', labelEn: 'Today Dashboard' },
  { key: 'orders', labelBn: 'অর্ডার ম্যানেজমেন্ট', labelEn: 'Orders Grid & Entry' },
  { key: 'print_engine', labelBn: 'প্রিন্ট ও ইনভয়েস', labelEn: 'Print & Invoices' },
  { key: 'packaging', labelBn: 'প্যাকেজিং ও QC', labelEn: 'Packaging & QC' },
  { key: 'couriers', labelBn: 'কুরিয়ার ও রেট', labelEn: 'Couriers & Rates' },
  { key: 'vendors', labelBn: 'ভেন্ডর ডিরেক্টরি', labelEn: 'Vendors Directory' },
  { key: 'vendor_ledger', labelBn: 'ভেন্ডর লেজার', labelEn: 'Vendor Ledger', immutableDelete: true },
  { key: 'payouts', labelBn: 'পেআউট ও এসক্রো', labelEn: 'Payouts & Escrow' },
  { key: 'catalog', labelBn: 'পণ্য ও ক্যাটালগ', labelEn: 'Products & Catalog' },
  { key: 'inventory', labelBn: 'স্টক ও ইনভেন্টরি', labelEn: 'Stock & Inventory' },
  { key: 'finance', labelBn: 'ফাইন্যান্স ও পিঅ্যান্ডএল', labelEn: 'Finance & P&L' },
  { key: 'expenses', labelBn: 'খরচ ও অ্যাড স্পেন্ড', labelEn: 'Expenses & Ad Spend' },
  { key: 'promos', labelBn: 'প্রোমো কোড', labelEn: 'Promo Codes' },
  { key: 'messaging', labelBn: 'মেসেজিং ও ইনবক্স', labelEn: 'Messaging & Inbox' },
  { key: 'automation', labelBn: 'অটোমেশন রুলস', labelEn: 'Automation Rules' },
  { key: 'google_sync', labelBn: 'গুগল শিট সিঙ্ক', labelEn: 'Google Sheets Sync' },
  { key: 'settings_control_center', labelBn: 'কন্ট্রোল সেন্টার ও সেটিংস', labelEn: 'Control Center & Settings' },
  { key: 'users_security', labelBn: 'ইউজার ও RBAC', labelEn: 'Users & RBAC' },
  { key: 'audit_logs', labelBn: 'অডিট লগ', labelEn: 'Audit Logs', immutableDelete: true },
];

type EditableModuleRow = {
  moduleKey: PermissionModuleKey;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
};

const permissionActions = [
  { key: 'canRead', bn: 'দেখা', en: 'Read' },
  { key: 'canCreate', bn: 'তৈরি', en: 'Create' },
  { key: 'canUpdate', bn: 'আপডেট', en: 'Update' },
  { key: 'canDelete', bn: 'মোছা', en: 'Delete' },
] as const;

function extractMatrixRows(role?: RoleDefinitionRecord): Record<PermissionModuleKey, EditableModuleRow> {
  const result = {} as Record<PermissionModuleKey, EditableModuleRow>;
  for (const mod of MODULE_META) {
    const existing: ModulePermissionRule | undefined = role?.permissions?.[mod.key];
    result[mod.key] = {
      moduleKey: mod.key,
      canRead: existing?.canRead ?? false,
      canCreate: existing?.canCreate ?? false,
      canUpdate: existing?.canUpdate ?? false,
      canDelete: mod.immutableDelete ? false : (existing?.canDelete ?? false),
    };
  }
  return result;
}

export function UsersRbacPanel({
  locale,
  isSuperAdmin,
  personalSecurity,
  currentUserId,
  currentUserRequiresTotp = false,
  activeRole,
  users,
  roles,
  auditLogs,
  createdTempCredentials,
  onCreatedTempCredentialsChange,
  onOpenSecurityReset,
  onActionFeedback,
  onRefreshWorkspace,
}: UsersRbacPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const staffUsers = React.useMemo(
    () => users.filter((u) => u.roleSlug !== 'vendor'),
    [users]
  );
  const staffRoles = React.useMemo(
    () => roles.filter((r) => r.roleSlug !== 'vendor'),
    [roles]
  );
  const roleName = React.useCallback((slug?: string) =>
    roleDisplayName(slug, locale, roles.find((role) => role.roleSlug === slug) ??
      (activeRole?.roleSlug === slug ? activeRole : undefined)), [activeRole, locale, roles]);
  const [section, setSection] = React.useState<'directory' | 'matrix' | 'audit' | 'personal'>(isSuperAdmin ? 'directory' : 'personal');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [revealCredential, setRevealCredential] = React.useState(false);
  const [moduleSearch, setModuleSearch] = React.useState('');
  const [refreshing, setRefreshing] = React.useState(false);
  const credentialHeading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    setCopiedCredentials(false);
    setRevealCredential(false);
    if (createdTempCredentials) credentialHeading.current?.focus();
  }, [createdTempCredentials]);

  // Create user state (staff roles only — vendor accounts are managed in Vendors -> Profile)
  const [newUsername, setNewUsername] = React.useState('');
  const [newEmail, setNewEmail] = React.useState('');
  const [newPhone, setNewPhone] = React.useState('');
  const [newDisplayNameBn, setNewDisplayNameBn] = React.useState('');
  const [newDisplayNameEn, setNewDisplayNameEn] = React.useState('');
  const [newRoleSlug, setNewRoleSlug] =
    React.useState<SystemRoleSlug>('marketing_manager');
  const [newMaxDiscountBp, setNewMaxDiscountBp] = React.useState<number>(1500);
  const [newInitialPassword, setNewInitialPassword] = React.useState('');
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [newMustChangePassword, setNewMustChangePassword] = React.useState(false);
  const [newRequire2fa, setNewRequire2fa] = React.useState<boolean>(false);
  const [creatingUser, setCreatingUser] = React.useState(false);
  const [copiedCredentials, setCopiedCredentials] = React.useState(false);

  // Sync role defaults on create role selection
  React.useEffect(() => {
    const matched = roles.find((r) => r.roleSlug === newRoleSlug);
    if (matched) {
      setNewMaxDiscountBp(matched.maxDiscountBp);
      setNewRequire2fa(matched.require2fa);
    }
  }, [newRoleSlug, roles]);

  // Role policy + 18-module matrix editor state
  const [customRoleSlug, setCustomRoleSlug] =
    React.useState<SystemRoleSlug>('marketing_manager');
  const [customRoleNameBn, setCustomRoleNameBn] =
    React.useState('মার্কেটিং ম্যানেজার');
  const [customRoleNameEn, setCustomRoleNameEn] =
    React.useState('Marketing Manager');
  const [customRoleMaxDiscBp, setCustomRoleMaxDiscBp] = React.useState<number>(1500);
  const [customRoleRequire2fa, setCustomRoleRequire2fa] = React.useState<boolean>(false);
  const [customRoleMaskPii, setCustomRoleMaskPii] = React.useState<boolean>(false);
  const [matrixDraft, setMatrixDraft] = React.useState<Record<PermissionModuleKey, EditableModuleRow>>(
    () => extractMatrixRows(roles.find((r) => r.roleSlug === 'marketing_manager'))
  );
  const [savingRole, setSavingRole] = React.useState(false);
  const selectedRole = roles.find((role) => role.roleSlug === customRoleSlug);

  const loadRoleDraft = React.useCallback((role: RoleDefinitionRecord) => {
    setCustomRoleNameBn(roleDisplayName(role.roleSlug, 'bn', role));
    setCustomRoleNameEn(roleDisplayName(role.roleSlug, 'en', role));
    setCustomRoleMaxDiscBp(role.maxDiscountBp);
    setCustomRoleRequire2fa(role.require2fa);
    setCustomRoleMaskPii(role.maskCustomerPiiForVendor);
    setMatrixDraft(extractMatrixRows(role));
  }, []);
  // An unrelated workspace refresh should not wipe an in-progress role draft.
  const selectedRoleVersion = JSON.stringify(selectedRole ?? null);
  React.useEffect(() => {
    const role = JSON.parse(selectedRoleVersion) as RoleDefinitionRecord | null;
    if (role) loadRoleDraft(role);
  }, [selectedRoleVersion, loadRoleDraft]);
  const storedMatrix = extractMatrixRows(selectedRole);
  const roleDirty = selectedRole ? (
    customRoleNameBn.trim() !== roleDisplayName(customRoleSlug, 'bn', selectedRole) ||
    customRoleNameEn.trim() !== roleDisplayName(customRoleSlug, 'en', selectedRole) ||
    customRoleMaxDiscBp !== selectedRole.maxDiscountBp ||
    customRoleRequire2fa !== selectedRole.require2fa ||
    customRoleMaskPii !== selectedRole.maskCustomerPiiForVendor ||
    MODULE_META.some(({ key }) => permissionActions.some(({ key: action }) => matrixDraft[key][action] !== storedMatrix[key][action]))
  ) : false;

  // Edit User Drawer state
  const [editingUser, setEditingUser] = React.useState<SanitizedAdminUserDTO | null>(null);
  const [editUsername, setEditUsername] = React.useState('');
  const [editEmail, setEditEmail] = React.useState('');
  const [editPhone, setEditPhone] = React.useState('');
  const [editDisplayNameBn, setEditDisplayNameBn] = React.useState('');
  const [editDisplayNameEn, setEditDisplayNameEn] = React.useState('');
  const [editRoleSlug, setEditRoleSlug] = React.useState<SystemRoleSlug>('marketing_manager');
  const [editMaxDiscountBp, setEditMaxDiscountBp] = React.useState<number>(0);
  const [editRequire2fa, setEditRequire2fa] = React.useState<boolean>(false);
  const [editIsActive, setEditIsActive] = React.useState<boolean>(true);
  const [savingEditUser, setSavingEditUser] = React.useState(false);
  const [editDrawerNotice, setEditDrawerNotice] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Set / Reset Password inside Edit User Drawer
  const [editNewPassword, setEditNewPassword] = React.useState('');
  const [editConfirmPassword, setEditConfirmPassword] = React.useState('');
  const [showEditPassword, setShowEditPassword] = React.useState(false);
  const [editMustChangePass, setEditMustChangePass] = React.useState(false);
  const [editAdminTotp, setEditAdminTotp] = React.useState('');
  const [savingEditPassword, setSavingEditPassword] = React.useState(false);
  // Directory & audit filters
  const [userSearch, setUserSearch] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState<string>('all');
  const [auditSearch, setAuditSearch] = React.useState('');

  const openEditDrawer = (u: SanitizedAdminUserDTO) => {
    setEditingUser(u);
    setEditUsername(u.username);
    setEditEmail(u.email ?? '');
    setEditPhone(u.phone ?? '');
    setEditDisplayNameBn(u.displayNameBn);
    setEditDisplayNameEn(u.displayNameEn);
    setEditRoleSlug(u.roleSlug === 'vendor' ? 'marketing_manager' : u.roleSlug);
    setEditMaxDiscountBp(u.maxDiscountBp);
    setEditRequire2fa(u.require2fa);
    setEditIsActive(u.isActive);
    setEditNewPassword('');
    setEditConfirmPassword('');
    setEditMustChangePass(false);
    setEditAdminTotp('');
    setShowEditPassword(false);
    setEditDrawerNotice(null);
  };

  const enrolled2faCount = React.useMemo(
    () => staffUsers.filter((u) => u.isActive && u.totpEnrolled).length,
    [staffUsers]
  );
  const pendingGateCount = React.useMemo(
    () => staffUsers.filter((u) => u.mustChangePassword).length,
    [staffUsers]
  );

  const filteredUsers = React.useMemo(() => {
    const q = userSearch.trim().replace(/^@/, '').toLowerCase();
    return staffUsers.filter((u) => {
      if (roleFilter !== 'all' && u.roleSlug !== roleFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayNameBn.toLowerCase().includes(q) ||
        u.displayNameEn.toLowerCase().includes(q) ||
        u.roleSlug.toLowerCase().includes(q) ||
        roleName(u.roleSlug).toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [staffUsers, userSearch, roleFilter, roleName]);

  const filteredAuditLogs = React.useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        log.actionCode.toLowerCase().includes(q) ||
        log.summaryBn.toLowerCase().includes(q) ||
        log.actorUsername.toLowerCase().includes(q) ||
        log.actorRole.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newInitialPassword.length > 0) {
      const strength = validateStrongPassword(newInitialPassword, {
        username: newUsername,
        email: newEmail,
      });
      if (!strength.valid) {
        onActionFeedback({
          type: 'error',
          text: bn ? strength.errorBn : strength.errorEn,
        });
        return;
      }
    }

    setCreatingUser(true);
    onCreatedTempCredentialsChange(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'create_user',
          username: newUsername,
          email: newEmail.trim(),
          phone: newPhone.trim() || null,
          displayNameBn: newDisplayNameBn,
          displayNameEn: newDisplayNameEn.trim() || newDisplayNameBn.trim(),
          roleSlug: newRoleSlug,
          maxDiscountBp: newMaxDiscountBp,
          initialPassword: newInitialPassword.length > 0 ? newInitialPassword : undefined,
          mustChangePassword: newInitialPassword.length > 0 ? newMustChangePassword : true,
          require2fa: newRequire2fa,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        user?: SanitizedAdminUserDTO;
        oneTimeTempPassword?: string;
        passwordSet?: boolean;
      };
      if (!res.ok || !data.success || (!data.oneTimeTempPassword && !data.passwordSet)) {
        onActionFeedback({
          type: 'error',
          text:
            data.errorBn ??
            t('ইউজার তৈরি করা যায়নি।', 'Failed to create user.'),
        });
      } else {
        setCreateOpen(false);
        if (data.oneTimeTempPassword) {
          onCreatedTempCredentialsChange({
            username: data.user!.username,
            tempPassword: data.oneTimeTempPassword,
            roleSlug: data.user!.roleSlug,
          });
          onActionFeedback({
            type: 'success',
            text: t(
              `@${data.user!.username} তৈরি হয়েছে — নিচের ওয়ান-টাইম পাসওয়ার্ড সংরক্ষণ করুন।`,
              `@${data.user!.username} created — save the one-time temporary password below.`
            ),
          });
        } else {
          onActionFeedback({
            type: 'success',
            text: t(
              `@${data.user!.username} নির্ধারিত পাসওয়ার্ডসহ সফলভাবে তৈরি হয়েছে।`,
              `@${data.user!.username} created with the specified password.`
            ),
          });
        }
        setNewUsername('');
        setNewEmail('');
        setNewPhone('');
        setNewDisplayNameBn('');
        setNewDisplayNameEn('');
        setNewInitialPassword('');
        setNewMustChangePassword(false);
        await onRefreshWorkspace();
      }
    } catch {
      onActionFeedback({ type: 'error', text: t('ইউজার তৈরি করা যায়নি।', 'Could not create the user. Refresh before retrying.') });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleUpdateRolePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    const original = roles.find((role) => role.roleSlug === customRoleSlug);
    if (!original || !roleDirty || savingRole) return;
    setSavingRole(true);
    try {
      const originalRows = extractMatrixRows(original);
      const moduleUpdates = MODULE_META.map(({ key }) => matrixDraft[key]).filter((row) =>
        permissionActions.some(({ key }) => row[key] !== originalRows[row.moduleKey][key]));
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_role_matrix',
          roleSlug: customRoleSlug,
          nameBn: customRoleNameBn.trim() === roleDisplayName(customRoleSlug, 'bn', original) ? original.nameBn : customRoleNameBn.trim(),
          nameEn: customRoleNameEn.trim() === roleDisplayName(customRoleSlug, 'en', original) ? original.nameEn : customRoleNameEn.trim(),
          maxDiscountBp: customRoleMaxDiscBp,
          maskCustomerPiiForVendor: customRoleMaskPii,
          require2fa: customRoleRequire2fa,
          moduleUpdates,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
      };
      if (res.ok && data.success) {
        onActionFeedback({
          type: 'success',
          text: t(
            'রোলের পরিবর্তন সংরক্ষণ করা হয়েছে।',
            'Role changes saved.'
          ),
        });
        await onRefreshWorkspace();
      } else {
        onActionFeedback({
          type: 'error',
          text:
            data.errorBn ??
            t('রোল পলিসি আপডেট ব্যর্থ হয়েছে।', 'Failed to update role policy.'),
        });
      }
    } catch {
      onActionFeedback({ type: 'error', text: t('রোল সংরক্ষণ করা যায়নি।', 'Could not save the role. Refresh before retrying.') });
    } finally {
      setSavingRole(false);
    }
  };

  const handleSaveEditUserProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditDrawerNotice(null);
    const cleanUsername = editUsername.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,40}$/.test(cleanUsername)) {
      const msg = t(
        'ইউজারনেম ৩ থেকে ৪০ অক্ষরের হতে হবে (ইংরেজি ছোট হাতের অক্ষর, সংখ্যা ও _)।',
        'Username must be 3-40 chars (lowercase letters, digits, _).'
      );
      setEditDrawerNotice({ type: 'error', text: msg });
      onActionFeedback({ type: 'error', text: msg });
      return;
    }
    if (editDisplayNameBn.trim().length < 2) {
      const msg = t('ইউজারের বাংলা নাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'Display name (BN) must be at least 2 characters.');
      setEditDrawerNotice({ type: 'error', text: msg });
      onActionFeedback({ type: 'error', text: msg });
      return;
    }

    const willRevokeSession =
      cleanUsername !== editingUser.username ||
      editRoleSlug !== editingUser.roleSlug ||
      (editEmail.trim() && editEmail.trim().toLowerCase() !== (editingUser.email ?? '').toLowerCase());

    setSavingEditUser(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_user_profile',
          targetUserId: editingUser.userId,
          ...(cleanUsername !== editingUser.username ? { username: cleanUsername } : {}),
          ...(editEmail.trim() ? { email: editEmail.trim() } : {}),
          phone: editPhone.trim() || null,
          displayNameBn: editDisplayNameBn.trim(),
          displayNameEn: editDisplayNameEn.trim() || editDisplayNameBn.trim(),
          roleSlug: editRoleSlug,
          ...(editRoleSlug !== editingUser.roleSlug ? { vendorId: null } : {}),
          maxDiscountBp: editMaxDiscountBp,
          require2fa: editRequire2fa,
          isActive: editIsActive,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        user?: SanitizedAdminUserDTO;
      };
      if (!res.ok || !data.success) {
        const msg = data.errorBn ?? t('ইউজার তথ্য আপডেট হয়নি।', 'Failed to update user profile.');
        setEditDrawerNotice({ type: 'error', text: msg });
        onActionFeedback({ type: 'error', text: msg });
        return;
      }
      if (data.user) {
        setEditingUser(data.user);
        setEditUsername(data.user.username);
      }
      const successMsg = willRevokeSession
        ? t(
            `@${data.user?.username ?? cleanUsername}-এর তথ্য আপডেট হয়েছে। নিরাপত্তার জন্য তার চলমান সেশন লগআউট হয়েছে।`,
            `Updated @${data.user?.username ?? cleanUsername}. Active sessions were signed out for security.`
          )
        : t(
            `@${data.user?.username ?? cleanUsername}-এর নাম, রোল ও অনুমতি আপডেট হয়েছে।`,
            `Updated profile, role, and permissions for @${data.user?.username ?? cleanUsername}.`
          );
      setEditDrawerNotice({ type: 'success', text: successMsg });
      onActionFeedback({ type: 'success', text: successMsg });
      await onRefreshWorkspace();
    } catch {
      const msg = t('প্রোফাইল সংরক্ষণ করা যায়নি।', 'Could not save the profile. Refresh before retrying.');
      setEditDrawerNotice({ type: 'error', text: msg });
      onActionFeedback({ type: 'error', text: msg });
    } finally {
      setSavingEditUser(false);
    }
  };

  const handleSetEditUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    const strength = validateStrongPassword(editNewPassword, {
      username: editingUser.username,
      email: editEmail,
    });
    if (!strength.valid) {
      onActionFeedback({
        type: 'error',
        text: bn ? strength.errorBn : strength.errorEn,
      });
      return;
    }
    if (editNewPassword !== editConfirmPassword) {
      onActionFeedback({
        type: 'error',
        text: t('নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।', 'Passwords do not match.'),
      });
      return;
    }
    if (currentUserRequiresTotp && editAdminTotp.trim().length < 6) {
      onActionFeedback({
        type: 'error',
        text: t('আপনার সুপার অ্যাডমিন 2FA কোড দিন।', 'Enter your Super Admin 2FA code.'),
      });
      return;
    }

    setSavingEditPassword(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'reset_user_security',
          targetUserId: editingUser.userId,
          action: 'set_password',
          newPassword: editNewPassword,
          mustChangePassword: editMustChangePass,
          adminTotpCode: editAdminTotp.trim(),
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string };
      if (!res.ok || !data.success) {
        onActionFeedback({
          type: 'error',
          text: data.errorBn ?? t('পাসওয়ার্ড সেট করা যায়নি।', 'Failed to set password.'),
        });
        return;
      }
      onActionFeedback({
        type: 'success',
        text: t(
          `@${editingUser.username}-এর নতুন পাসওয়ার্ড সফলভাবে সেট করা হয়েছে।`,
          `New password set for @${editingUser.username}.`
        ),
      });
      setEditNewPassword('');
      setEditConfirmPassword('');
      setEditAdminTotp('');
      await onRefreshWorkspace();
    } catch {
      onActionFeedback({ type: 'error', text: t('পাসওয়ার্ড সেট করা যায়নি।', 'Could not set the password. Refresh before retrying.') });
    } finally {
      setSavingEditPassword(false);
    }
  };

  const requestSecurityAction = (
    target: SanitizedAdminUserDTO,
    action: 'reset_password' | 'reset_2fa' | 'unlock_account',
  ) => {
    setEditingUser(null);
    setEditNewPassword('');
    setEditConfirmPassword('');
    setEditAdminTotp('');
    onOpenSecurityReset({ userId: target.userId, username: target.username, roleSlug: target.roleSlug, action });
  };

  const selectClass =
    'w-full min-w-0 min-h-11 rounded-lg border border-border bg-bg px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink md:text-sm';
  const fieldClass = `${selectClass} pl-9`;
  const sections = isSuperAdmin ? [
    { id: 'directory', icon: Users, label: t('স্টাফ তালিকা', 'Staff directory') },
    { id: 'matrix', icon: Lock, label: t('রোল ম্যাট্রিক্স', 'Role matrix') },
    { id: 'audit', icon: FileText, label: t('অডিট লগ', 'Audit log') },
    { id: 'personal', icon: ShieldCheck, label: t('নিজের নিরাপত্তা', 'My security') },
  ] as const : [];
  const view = isSuperAdmin ? section : 'personal';
  const moduleQuery = moduleSearch.trim().toLowerCase();
  const visibleModules = MODULE_META.filter(({ key, labelBn, labelEn }) =>
    !moduleQuery || [key, labelBn, labelEn].some((value) => value.toLowerCase().includes(moduleQuery)));
  const percent = (bp: number) => new Intl.NumberFormat(locale === 'bn' ? 'bn-BD' : 'en', {
    style: 'percent', maximumFractionDigits: 2,
  }).format(bp / 10_000);

  return (
    <section aria-labelledby="rbac-title" className="min-w-0 space-y-5">
      <header className="relative isolate overflow-hidden rounded-2xl border border-border bg-surface px-5 py-6 sm:px-8 sm:py-8">
        <ShieldCheck aria-hidden="true" className="pointer-events-none absolute -right-8 -bottom-16 -z-10 size-64 rotate-12 text-ink/[.055] sm:right-12 sm:size-80" />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-muted">
              <ShieldCheck aria-hidden="true" className="size-4" /> {t('সিস্টেম ও নিরাপত্তা / অ্যাক্সেস কন্ট্রোল', 'SYSTEM & SECURITY / ACCESS CONTROL')}
            </p>
            <h1 id="rbac-title" className="font-display text-3xl leading-tight font-bold tracking-tight text-ink sm:text-5xl">
              {isSuperAdmin ? t('ইউজার ও RBAC সিকিউরিটি ম্যাট্রিক্স', 'Users & RBAC Security Matrix') : t('নিজের অ্যাকাউন্ট ও নিরাপত্তা', 'My account & security')}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {isSuperAdmin ? t('স্টাফ অ্যাকাউন্ট, রোলের অনুমতি ও নিরাপত্তার সাম্প্রতিক কার্যক্রম এক জায়গায় দেখুন।', 'Manage staff access, review role policy, and track recent security activity.') : t('নিজের প্রোফাইল, পাসওয়ার্ড ও অথেনটিকেটর পরিচালনা করুন।', 'Manage your own profile, password, and authenticator.')}
            </p>
            {isSuperAdmin && <div className="mt-4"><Badge status="neutral">{roleName(activeRole?.roleSlug ?? 'super_admin')}</Badge></div>}
          </div>
          {isSuperAdmin && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="min-h-11" isLoading={refreshing} onClick={async () => {
                setRefreshing(true);
                try { await onRefreshWorkspace(); } finally { setRefreshing(false); }
              }} leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}>
                {t('রিফ্রেশ', 'Refresh')}
              </Button>
              <Button size="sm" className="min-h-11" onClick={() => {
                onCreatedTempCredentialsChange(null);
                setCreateOpen(true);
              }} leftIcon={<UserPlus className="size-4" aria-hidden="true" />}>
                {t('স্টাফ যোগ করুন', 'Add staff')}
              </Button>
            </div>
          )}
        </div>
      </header>

      {isSuperAdmin && <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        {[
          { label: t('স্টাফ অ্যাকাউন্ট', 'Staff accounts'), value: staffUsers.length, detail: t('ভেন্ডর বাদে', 'Excludes vendors') },
          { label: t('চালু অথেনটিকেটর', '2FA enrolled'), value: enrolled2faCount, detail: t('সক্রিয় স্টাফ অ্যাকাউন্টে', 'Active staff accounts') },
          { label: t('পাসওয়ার্ড বদল বাকি', 'Password change pending'), value: pendingGateCount, detail: t('পরবর্তী সাইন-ইনে', 'At next sign-in') },
          { label: t('সিস্টেম রোল', 'System roles'), value: roles.length, detail: t('স্টাফ ও ভেন্ডর', 'Staff and vendor roles') },
        ].map(({ label, value, detail }) => (
          <div key={label} className="min-w-0 space-y-1 bg-bg p-3.5 sm:p-5">
            <dt className="text-xs font-semibold text-muted sm:text-sm">{label}</dt>
            <dd className="font-mono text-2xl leading-tight font-semibold text-ink tabular-nums sm:text-3xl">{formatLocaleNumber(value, locale)}</dd>
            <dd className="text-xs text-muted">{detail}</dd>
          </div>
        ))}
      </dl>}

      {isSuperAdmin && createdTempCredentials && (
        <aside aria-labelledby="rbac-credential-title" className="space-y-3 rounded-xl border border-border border-l-4 border-l-ink bg-surface p-4 sm:p-5">
          <h2 ref={credentialHeading} tabIndex={-1} id="rbac-credential-title" className="text-sm font-bold text-ink">{t('একবার ব্যবহারযোগ্য অস্থায়ী পাসওয়ার্ড', 'One-time temporary password')}</h2>
          <p className="text-sm text-ink wrap-anywhere">@{createdTempCredentials.username} · {roleName(createdTempCredentials.roleSlug)}</p>
          <p className="text-xs text-muted">{t('৩০ মিনিটের মধ্যে ব্যবহার করুন। শুধু অনুমোদিত ব্যক্তির সঙ্গে নিরাপদ মাধ্যমে শেয়ার করুন।', 'Expires after 30 minutes. Share only with the intended user through an approved secure channel.')}</p>
          {revealCredential && <p className="rounded-lg border border-border bg-bg p-3 font-mono text-sm break-all text-ink">{createdTempCredentials.tempPassword}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setRevealCredential(!revealCredential)}>
              {revealCredential ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
            </Button>
            <Button type="button" variant="outline" size="sm" leftIcon={copiedCredentials ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(createdTempCredentials.tempPassword);
                  setCopiedCredentials(true);
                } catch {
                  onActionFeedback({ type: 'error', text: t('কপি করা যায়নি। প্রয়োজনে পাসওয়ার্ড দেখুন।', 'Clipboard unavailable. Reveal the password to copy it manually.') });
                }
              }}>
              {copiedCredentials ? t('পাসওয়ার্ড কপি হয়েছে', 'Password copied') : t('পাসওয়ার্ড কপি করুন', 'Copy password')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => onCreatedTempCredentialsChange(null)} leftIcon={<X className="size-4" aria-hidden="true" />}>
              {t('সরান', 'Dismiss')}
            </Button>
          </div>
        </aside>
      )}

      {isSuperAdmin && <div role="tablist" aria-label={t('নিরাপত্তা বিভাগসমূহ', 'Security sections')} className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1 sm:grid-cols-4">
        {sections.map(({ id, icon: Icon, label }, index) => (
          <button key={id} type="button" role="tab" id={`rbac-tab-${id}`} aria-controls={`rbac-panel-${id}`}
            aria-selected={view === id} tabIndex={view === id ? 0 : -1} onClick={() => setSection(id)}
            onKeyDown={(event) => {
              const count = sections.length;
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 :
                event.key === 'ArrowRight' ? (index + 1) % count : event.key === 'ArrowLeft' ? (index + count - 1) % count : -1;
              const target = sections[next]?.id;
              if (!target) return;
              event.preventDefault();
              setSection(target);
              event.currentTarget.parentElement?.querySelector<HTMLElement>(`#rbac-tab-${target}`)?.focus();
            }}
            className={`flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ink sm:px-4 sm:text-sm ${view === id ? 'bg-ink text-bg shadow-sm focus-visible:outline-offset-2' : 'text-ink hover:bg-bg'}`}>
            <Icon aria-hidden="true" className="size-4 shrink-0" /> <span>{label}</span>
          </button>
        ))}
      </div>}

      <div id="rbac-panel-personal" role={isSuperAdmin ? 'tabpanel' : undefined} aria-labelledby={isSuperAdmin ? 'rbac-tab-personal' : undefined} hidden={view !== 'personal'}>
        {view === 'personal' && personalSecurity}
      </div>

      {isSuperAdmin && <ResponsiveSheet open={createOpen} onOpenChange={(open) => {
        if (!creatingUser) {
          setCreateOpen(open);
          if (!open) { setNewInitialPassword(''); setShowNewPassword(false); setNewMustChangePassword(false); }
        }
      }} title={t('স্টাফ অ্যাকাউন্ট তৈরি করুন', 'Create staff account')}
        description={t('ভেন্ডরের লগইন শুধু ভেন্ডর প্রোফাইল থেকে তৈরি করুন।', 'For vendor accounts, use Vendors → Profile.')}
      >
            <form onSubmit={handleCreateUser} className="space-y-3">
              <Input
                label={t(
                  'ইউজারনেম (ছোট হাতের ইংরেজি/সংখ্যা) *',
                  'Username (lowercase letters/numbers) *'
                )}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="staff_rahim"
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('ইমেইল (বাধ্যতামূলক) *', 'Email (required) *')}
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="staff@example.com"
                  required
                />
                <Input
                  label={t('মোবাইল নম্বর (ঐচ্ছিক)', 'Mobile number (optional)')}
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="01711002233"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('বাংলা নাম (Display Name BN) *', 'Display Name (BN) *')}
                  value={newDisplayNameBn}
                  onChange={(e) => setNewDisplayNameBn(e.target.value)}
                  placeholder="রহিম উদ্দিন"
                  required
                />
                <Input
                  label={t('ইংরেজি নাম (Display Name EN)', 'Display Name (EN)')}
                  value={newDisplayNameEn}
                  onChange={(e) => setNewDisplayNameEn(e.target.value)}
                  placeholder="Rahim Uddin"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="create-user-role-select"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('রোল নির্বাচন করুন *', 'Select Role *')}
                  </label>
                  <select
                    id="create-user-role-select"
                    aria-label={t('রোল নির্বাচন করুন', 'Select Role')}
                    value={newRoleSlug}
                    onChange={(e) =>
                      setNewRoleSlug(e.target.value as SystemRoleSlug)
                    }
                    className={selectClass}
                  >
                    {staffRoles.map((r) => (
                      <option key={r.roleSlug} value={r.roleSlug}>
                        {roleName(r.roleSlug)}
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  label={t(
                    `সর্বোচ্চ ছাড় সীমা (BP, ${(newMaxDiscountBp / 100).toFixed(1)}%)`,
                    `Max Discount Cap (BP, ${(newMaxDiscountBp / 100).toFixed(1)}%)`
                  )}
                  type="number"
                  min={0}
                  max={5000}
                  value={String(newMaxDiscountBp)}
                  onChange={(e) =>
                    setNewMaxDiscountBp(Math.max(0, Math.min(5000, Number(e.target.value) || 0)))
                  }
                />
              </div>

              {/* Optional Custom Password */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="create-user-password"
                    className="block text-xs font-medium text-ink"
                  >
                    {t(
                      'পাসওয়ার্ড (ঐচ্ছিক — ১২+ অক্ষর বা খালি রাখলে ১-কালীন পাসওয়ার্ড)',
                      'Password (optional — 12+ chars or leave blank for auto 1-time)'
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setNewInitialPassword(suggestStrongPassword(16));
                      setShowNewPassword(true);
                    }}
                    className="inline-flex items-center gap-1 min-h-[44px] lg:min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-surface text-[11px] font-medium text-ink hover:border-ink cursor-pointer"
                  >
                    <KeyRound className="w-3 h-3" aria-hidden="true" />
                    <span>{t('শক্তিশালী পাসওয়ার্ড', 'Suggest Strong')}</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="create-user-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newInitialPassword}
                    onChange={(e) => setNewInitialPassword(e.target.value)}
                    placeholder={t('কমপক্ষে ১২ অক্ষর (বড়/ছোট, সংখ্যা, চিহ্ন)...', 'Min 12 chars (upper, lower, digit, symbol)...')}
                    className={`${selectClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 lg:right-1 lg:w-10 lg:h-10 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {newInitialPassword.length > 0 && (
                  <PasswordStrengthChecklist
                    password={newInitialPassword}
                    username={newUsername}
                    email={newEmail}
                    locale={locale}
                    className="pt-1"
                  />
                )}
              </div>

              <div className="space-y-2 rounded-[var(--radius-sm)] border border-border bg-surface p-3 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRequire2fa}
                    onChange={(e) => setNewRequire2fa(e.target.checked)}
                    className="h-4 w-4 accent-ink"
                  />
                  <span className="text-ink font-medium">
                    {t(
                      'লগইনে 2FA (Authenticator) বাধ্যতামূলক করুন',
                      'Require 2FA (Authenticator) on login'
                    )}
                  </span>
                </label>

                {newInitialPassword.length > 0 && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newMustChangePassword}
                      onChange={(e) => setNewMustChangePassword(e.target.checked)}
                      className="h-4 w-4 accent-ink"
                    />
                    <span className="text-ink">
                      {t(
                        'প্রথম লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক করুন',
                        'Force password change on first login'
                      )}
                    </span>
                  </label>
                )}
              </div>

              <Button type="submit" variant="primary" size="md" isLoading={creatingUser}>
                {newInitialPassword.length > 0
                  ? t('নির্ধারিত পাসওয়ার্ডসহ ইউজার তৈরি করুন', 'Create User with Password')
                  : t('ইউজার ও ওয়ান-টাইম পাসওয়ার্ড তৈরি করুন', 'Create User & Generate Temp Password')}
              </Button>
            </form>

      </ResponsiveSheet>}

      {isSuperAdmin && <div id="rbac-panel-matrix" role="tabpanel" aria-labelledby="rbac-tab-matrix" hidden={view !== 'matrix'}>
        <Card surface="bg" padding="md" className="min-w-0 space-y-5">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <h2 className="text-lg font-bold text-ink">{t('রোল ও মডিউলের অনুমতি', 'Role policy & module permissions')}</h2>
              <p className="mt-1 max-w-2xl text-sm text-muted">{t('এগুলো সংরক্ষিত মডিউল নিয়ম। সার্ভারের বিশেষ শর্ত, ডেটার সীমা ও অ্যাকাউন্টের নিয়ম আলাদাভাবে প্রযোজ্য।', 'These are stored module rules, not a live access test. Server restrictions, data scope, and account policies still apply.')}</p>
            </div>
            <Badge status="neutral">{t(`${formatLocaleNumber(MODULE_META.length, locale)} মডিউল`, `${MODULE_META.length} modules`)}</Badge>
          </header>
            <form onSubmit={handleUpdateRolePolicy} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="rbac-role-slug-select"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('সিস্টেম রোল নির্বাচন করুন *', 'Select System Role *')}
                  </label>
                  <select
                    id="rbac-role-slug-select"
                    value={customRoleSlug}
                    onChange={(e) => {
                      if (roleDirty && !window.confirm(t('সংরক্ষণ না করা পরিবর্তন বাদ দেবেন?', 'Discard unsaved changes for this role?'))) return;
                      setCustomRoleSlug(e.target.value as SystemRoleSlug);
                    }} disabled={savingRole}
                    className={selectClass}
                  >
                    {roles.map((r) => (
                      <option key={r.roleSlug} value={r.roleSlug}>
                        {roleName(r.roleSlug)}
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  label={t(
                    `সর্বোচ্চ ডিসকাউন্ট (BP, ${(customRoleMaxDiscBp / 100).toFixed(1)}%)`,
                    `Max Authorized Discount (BP, ${(customRoleMaxDiscBp / 100).toFixed(1)}%)`
                  )}
                  type="number"
                  min={0}
                  max={5000}
                  value={String(customRoleMaxDiscBp)}
                  onChange={(e) =>
                    setCustomRoleMaxDiscBp(Math.max(0, Math.min(5000, Number(e.target.value) || 0)))
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('রোলের বাংলা নাম *', 'Role Name (BN) *')}
                  value={customRoleNameBn}
                  onChange={(e) => setCustomRoleNameBn(e.target.value)}
                  placeholder="মার্কেটিং ম্যানেজার"
                  required
                />
                <Input
                  label={t('রোলের ইংরেজি নাম *', 'Role Name (EN) *')}
                  value={customRoleNameEn}
                  onChange={(e) => setCustomRoleNameEn(e.target.value)}
                  placeholder="Marketing Manager"
                  required
                />
              </div>

              <div className="flex flex-wrap gap-4 rounded-[var(--radius-sm)] border border-border bg-surface p-3 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customRoleRequire2fa}
                    onChange={(e) => setCustomRoleRequire2fa(e.target.checked)}
                    className="h-4 w-4 accent-ink"
                  />
                  <span className="text-ink font-medium">
                    {t('এই রোলের ডিফল্ট 2FA চালু রাখুন', 'Default 2FA required for this role')}
                  </span>
                </label>

                {customRoleSlug === 'vendor' && <label className="flex min-h-11 items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customRoleMaskPii}
                    onChange={(e) => setCustomRoleMaskPii(e.target.checked)}
                    className="h-4 w-4 accent-ink"
                  />
                  <span className="text-ink font-medium">
                    {t(
                      'ভেন্ডরের জন্য গ্রাহকের ফোন/ঠিকানা মাস্ক করুন',
                      'Mask customer phone/address for vendor'
                    )}
                  </span>
                </label>}
              </div>

              {customRoleSlug === 'super_admin' && (
                <p className="rounded-lg border border-border bg-surface p-3 text-sm text-ink">
                  {t('সুপার অ্যাডমিনের সার্ভার-নির্ধারিত অনুমতি এই ম্যাট্রিক্স দিয়ে সীমিত করা যায় না। এখানে সংরক্ষিত নিয়মগুলো শুধু দেখা যায়।', 'Super Admin has built-in access. The stored module rules are shown for reference and cannot restrict that access.')}
                </p>
              )}
              {customRoleSlug === 'vendor' && (
                <p className="rounded-lg border border-border bg-surface p-3 text-sm text-ink">
                  {t('ভেন্ডররা আলাদা পোর্টাল ব্যবহার করেন। এই নিয়ম অ্যাডমিন ওয়ার্কস্পেসে প্রবেশাধিকার দেয় না।', 'Vendors use a separate portal. These rules do not grant access to the admin workspace.')}
                </p>
              )}
              <div className="relative max-w-sm">
                <Search aria-hidden="true" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                <input type="search" aria-label={t('মডিউল খুঁজুন', 'Search modules')} placeholder={t('মডিউল খুঁজুন…', 'Search modules…')} value={moduleSearch} onChange={(event) => setModuleSearch(event.target.value)} className={fieldClass} />
              </div>
              <div className="overflow-hidden rounded-xl border border-border bg-bg">
                <table className="w-full table-fixed text-left text-xs sm:text-sm">
                  <caption className="sr-only">{t('মডিউল অনুযায়ী সংরক্ষিত নিয়ম', 'Stored permissions by module')}</caption>
                  <thead className="border-b border-border bg-surface text-muted">
                    <tr>
                      <th scope="col" className="w-[40%] p-2 sm:p-3">{t('মডিউল', 'Module')}</th>
                      {permissionActions.map(({ key, bn, en }) => <th scope="col" key={key} className="px-0.5 py-3 text-center font-semibold wrap-anywhere">{t(bn, en)}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleModules.map((mod) => (
                      <tr key={mod.key} className="hover:bg-surface/70">
                        <th scope="row" className="p-2 font-medium text-ink wrap-anywhere sm:p-3">{t(mod.labelBn, mod.labelEn)}</th>
                        {permissionActions.map(({ key, bn, en }) => {
                          const locked = key === 'canDelete' && mod.immutableDelete;
                          const checked = matrixDraft[mod.key][key];
                          return (
                            <td key={key} className="text-center">
                              {locked || customRoleSlug === 'super_admin' ? (
                                <span className="inline-flex min-h-11 items-center justify-center text-muted"
                                  title={locked ? t('স্থায়ীভাবে বন্ধ', 'Permanently blocked') : t('শুধু দেখার জন্য', 'Read-only')}>
                                  <span className="sr-only">{t(mod.labelBn, mod.labelEn)} · {t(bn, en)} · {locked ? t('লক করা', 'Locked') : checked ? t('সংরক্ষিত: চালু', 'Stored: enabled') : t('সংরক্ষিত: বন্ধ', 'Stored: disabled')}</span>
                                  {locked ? <Lock className="size-4" aria-hidden="true" /> : checked ? <Check className="size-4" aria-hidden="true" /> : <span aria-hidden="true">—</span>}
                                </span>
                              ) : (
                                <label className="flex min-h-11 w-full cursor-pointer items-center justify-center">
                                  <input type="checkbox" aria-label={`${t(mod.labelBn, mod.labelEn)} · ${t(bn, en)}`} checked={checked} disabled={savingRole || !selectedRole}
                                    onChange={(event) => {
                                      const next = event.target.checked;
                                      setMatrixDraft((prev) => ({ ...prev, [mod.key]: { ...prev[mod.key], [key]: next } }));
                                    }} className="size-4 accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink" />
                                </label>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    {!visibleModules.length && <tr><td colSpan={5} className="p-4 text-center text-muted">{t('কোনো মডিউল মেলেনি।', 'No matching modules.')}</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="flex items-start gap-2 text-xs text-muted"><Lock className="size-4 shrink-0" aria-hidden="true" /> {t('অডিট লগ ও ভেন্ডর লেজার মুছে ফেলা স্থায়ীভাবে বন্ধ।', 'Deleting audit logs and vendor ledger records is permanently blocked.')}</p>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3">
                <p role="status" className="text-sm font-medium text-ink">{roleDirty ? t('সংরক্ষণ বাকি', 'Unsaved changes') : t('কোনো পরিবর্তন নেই', 'No unsaved changes')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={!roleDirty || savingRole} onClick={() => selectedRole && loadRoleDraft(selectedRole)}>{t('বাতিল', 'Discard changes')}</Button>
                  <Button type="submit" size="sm" disabled={!selectedRole || !roleDirty} isLoading={savingRole}>{t('রোলের পরিবর্তন সংরক্ষণ করুন', 'Save role changes')}</Button>
                </div>
              </div>
            </form>
          </Card>
      </div>}

      {isSuperAdmin && <div id="rbac-panel-directory" role="tabpanel" aria-labelledby="rbac-tab-directory" hidden={view !== 'directory'}>
      <Card surface="bg" padding="md" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-muted" aria-hidden="true" />
              <h2 className="text-base font-bold text-ink">
                {t(
                  'স্টাফ অ্যাকাউন্ট',
                  'Staff accounts'
                )}
              </h2>
            </div>
            <p className="text-[11px] text-muted">
              {t(
                'স্টাফের অ্যাক্সেস ও অ্যাকাউন্টের অবস্থা দেখুন। ভেন্ডরের লগইন ভেন্ডর প্রোফাইলে পরিচালিত হয়।',
                'Review staff access and account status. Vendor logins are managed in Vendors → Profile.'
              )}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('ইউজার খুঁজুন', 'Search users')}
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder={t('নাম বা @ইউজারনেম...', 'Name or @username...')}
                className="w-full sm:w-52 min-h-[44px] pl-8 pr-3 py-1.5 text-base md:text-xs bg-surface text-ink border border-border rounded-[var(--radius-sm)] focus:outline-none focus:border-ink"
              />
            </div>

            <select
              aria-label={t('রোল দিয়ে ফিল্টার', 'Filter by role')}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="min-h-[44px] px-3 py-1.5 text-base md:text-xs bg-surface text-ink border border-border rounded-[var(--radius-sm)] focus:outline-none focus:border-ink"
            >
              <option value="all">{t('সব স্টাফ রোল', 'All Staff Roles')}</option>
              {staffRoles.map((r) => (
                <option key={r.roleSlug} value={r.roleSlug}>
                  {roleName(r.roleSlug)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p role="status" className="text-xs text-muted">{t(`${formatLocaleNumber(filteredUsers.length, locale)} / ${formatLocaleNumber(staffUsers.length, locale)} স্টাফ অ্যাকাউন্ট`, `${filteredUsers.length} of ${staffUsers.length} staff accounts`)}</p>
        {filteredUsers.length === 0 ? (
          <EmptyState title={t('কোনো স্টাফ মেলেনি', 'No matching staff')} description={t('অন্য নাম বা রোল দিয়ে খুঁজুন।', 'Try a different name, username, or role.')} />
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {filteredUsers.map((user) => {
              const name = (bn ? user.displayNameBn : user.displayNameEn) || user.displayNameBn || user.username;
              const locked = Boolean(user.lockedUntilIso && Date.parse(user.lockedUntilIso) > Date.now());
              const self = user.userId === currentUserId;
              return (
                <li key={user.userId} className="grid min-w-0 gap-3 p-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center sm:p-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface font-bold text-ink">{Array.from(name)[0]?.toLocaleUpperCase(locale)}</span>
                    <div className="min-w-0 wrap-anywhere">
                      <h3 className="font-semibold text-ink">{name}</h3>
                      <p className="text-xs text-muted">@{user.username}{self && ` · ${t('আপনি', 'You')}`}</p>
                      <p className="mt-1 text-xs font-semibold text-ink">{roleName(user.roleSlug)}</p>
                    </div>
                  </div>
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge status={user.isActive ? 'success' : 'danger'}>{user.isActive ? t('সক্রিয়', 'Active') : t('নিষ্ক্রিয়', 'Inactive')}</Badge>
                      {locked && <Badge status="danger">{t('লক করা', 'Locked')}</Badge>}
                      {user.mustChangePassword && <Badge status="warning">{t('পাসওয়ার্ড বদল বাকি', 'Password change pending')}</Badge>}
                      <Badge status={user.totpEnrolled ? 'success' : user.require2fa ? 'warning' : 'neutral'}>
                        {user.totpEnrolled ? t('2FA চালু', '2FA enrolled') : user.require2fa ? t('2FA সেটআপ বাকি', '2FA setup pending') : t('2FA বন্ধ', '2FA off')}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted">{t('সর্বোচ্চ ছাড়', 'Discount cap')}: <span className="font-mono text-ink">{percent(user.maxDiscountBp)}</span></p>
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <Button size="sm" variant="outline" className="min-h-11" onClick={() => openEditDrawer(user)} leftIcon={<Edit3 className="size-4" aria-hidden="true" />} aria-label={`${t('অ্যাকাউন্ট পরিচালনা করুন', 'Manage account')} @${user.username}`}>
                      {t('অ্যাকাউন্ট পরিচালনা', 'Manage account')}
                    </Button>
                    {(locked || user.failedLoginAttempts > 0) && <Button size="sm" variant="outline" className="min-h-11" onClick={() => requestSecurityAction(user, 'unlock_account')} leftIcon={<Unlock className="size-4" aria-hidden="true" />}>
                      {t('আনলক', 'Unlock')}
                    </Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      </div>}

      {isSuperAdmin && <div id="rbac-panel-audit" role="tabpanel" aria-labelledby="rbac-tab-audit" hidden={view !== 'audit'}>
      <Card surface="bg" padding="md" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="w-4 h-4 text-muted" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink">
              {t(
                'সাম্প্রতিক অডিট লগ',
                'Recent audit log'
              )}
            </h2>
            <Badge status="info">
              {t('শুধু পড়ার জন্য', 'Read only')}
            </Badge>
          </div>

          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label={t('অডিট লগ খুঁজুন', 'Search audit logs')}
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder={t('অ্যাকশন বা ইউজার...', 'Action or @actor...')}
              className="w-full sm:w-56 min-h-[44px] pl-8 pr-3 py-1.5 text-base md:text-xs bg-surface text-ink border border-border rounded-[var(--radius-sm)] focus:outline-none focus:border-ink"
            />
          </div>
        </div>

        <p className="text-xs text-muted">{t('ওয়ার্কস্পেস সর্বশেষ ১০০টি অডিট ইভেন্ট পর্যন্ত দেখায়।', 'The workspace shows up to the 100 most recent audit events.')}</p>
        {filteredAuditLogs.length === 0 ? (
          <EmptyState
            title={t('কোনো অডিট লগ পাওয়া যায়নি', 'No matching audit logs')}
            description={t(
              'সার্চ ফিল্টার পরিবর্তন করে পুনরায় দেখুন।',
              'Adjust your search filter to see audit events.'
            )}
          />
        ) : (
          <div tabIndex={0} role="region" aria-label={t('অডিট ইভেন্ট', 'Audit events')} className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-surface text-xs max-h-[420px] overflow-y-auto">
            {filteredAuditLogs.map((log) => (
              <div
                key={log.id}
                className="p-3.5 bg-bg flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[11px] wrap-anywhere px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-ink">
                      {log.actionCode}
                    </span>
                    <span className="text-ink">{log.summaryBn}</span>
                  </div>
                </div>
                <div className="text-muted text-xs tabular-nums wrap-anywhere">
                  @{log.actorUsername} · {roleName(log.actorRole)} ·{' '}
                  {formatLocaleDateTime(log.createdAt, locale)}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      </div>}

      {/* Edit staff account */}
      <ResponsiveSheet
        open={isSuperAdmin && Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open && !savingEditUser && !savingEditPassword) {
            setEditingUser(null);
            setEditNewPassword('');
            setEditConfirmPassword('');
            setEditAdminTotp('');
          }
        }}
        size="wide"
        title={
          editingUser
            ? t(
                `@${editingUser.username} — নাম, রোল ও পাসওয়ার্ড`,
                `@${editingUser.username} — Profile, Role & Password`
              )
            : ''
        }
        description={
          editingUser
            ? `${(bn ? editingUser.displayNameBn : editingUser.displayNameEn) || editingUser.displayNameBn} · ${roleName(editingUser.roleSlug)}`
            : undefined
        }
      >
        {editingUser && (
          <div className="space-y-5 text-xs">
            {/* Section A: Name, Role, Vendor Link, Discount Cap, 2FA Policy & Active */}
            <form
              onSubmit={handleSaveEditUserProfile}
              className="space-y-3.5 rounded-[var(--radius-md)] border border-border bg-surface/50 p-4"
            >
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h3 className="text-sm font-bold text-ink">
                  {t('নাম, রোল ও অনুমতি সেটিংস', 'Name, Role & Permissions')}
                </h3>
                <span className="font-mono text-[11px] text-muted">
                  @{editingUser.username}
                </span>
              </div>

              {editDrawerNotice && (
                <div
                  role="status"
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    editDrawerNotice.type === 'success'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200'
                  }`}
                >
                  {editDrawerNotice.text}
                </div>
              )}

              <Input
                label={t('লগইন ইউজারনেম (a-z, 0-9, _) *', 'Login Username (a-z, 0-9, _) *')}
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                placeholder="staff_username"
                className="font-mono"
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('বাংলা নাম (BN) *', 'Display Name (BN) *')}
                  value={editDisplayNameBn}
                  onChange={(e) => setEditDisplayNameBn(e.target.value)}
                  required
                />
                <Input
                  label={t('ইংরেজি নাম (EN)', 'Display Name (EN)')}
                  value={editDisplayNameEn}
                  onChange={(e) => setEditDisplayNameEn(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('ইমেইল (পাসওয়ার্ড রিকভারি)', 'Email (password recovery)')}
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="staff@example.com"
                  required={Boolean(editingUser.email)}
                />
                <Input
                  label={t('মোবাইল নম্বর', 'Mobile number')}
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="01711002233"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-user-role-select"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('রোল *', 'Role *')}
                  </label>
                  <select
                    id="edit-user-role-select"
                    value={editRoleSlug}
                    disabled={editingUser.userId === currentUserId}
                    onChange={(e) => setEditRoleSlug(e.target.value as SystemRoleSlug)}
                    className={`${selectClass} disabled:opacity-60`}
                  >
                    {staffRoles.map((r) => (
                      <option key={r.roleSlug} value={r.roleSlug}>
                        {roleName(r.roleSlug)}
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  label={t(
                    `সর্বোচ্চ ছাড় সীমা (BP, ${(editMaxDiscountBp / 100).toFixed(1)}%)`,
                    `Max Discount Cap (BP, ${(editMaxDiscountBp / 100).toFixed(1)}%)`
                  )}
                  type="number"
                  min={0}
                  max={5000}
                  value={String(editMaxDiscountBp)}
                  onChange={(e) =>
                    setEditMaxDiscountBp(Math.max(0, Math.min(5000, Number(e.target.value) || 0)))
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-[var(--radius-sm)] border border-border bg-bg p-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editRequire2fa}
                    onChange={(e) => setEditRequire2fa(e.target.checked)}
                    className="h-4 w-4 accent-ink"
                  />
                  <span className="text-ink font-medium">
                    {t('2FA বাধ্যতামূলক', 'Require 2FA')}
                  </span>
                </label>

                <label
                  className={`flex items-center gap-2 ${
                    editingUser.userId === currentUserId ? 'opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={editIsActive}
                    disabled={editingUser.userId === currentUserId}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                    className="h-4 w-4 accent-ink"
                  />
                  <span className="text-ink font-medium">
                    {t('অ্যাকাউন্ট সক্রিয় (Active)', 'Account Active')}
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Button type="submit" variant="primary" size="sm" isLoading={savingEditUser}>
                  {t('নাম ও অনুমতি সংরক্ষণ করুন', 'Save Profile & Permissions')}
                </Button>
              </div>
            </form>

            {/* Section B: Direct Password Set / Change */}
            <form
              onSubmit={handleSetEditUserPassword}
              className="space-y-3.5 rounded-[var(--radius-md)] border border-border bg-surface/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-muted" aria-hidden="true" />
                  <span>{t('নতুন পাসওয়ার্ড সেট / পরিবর্তন করুন', 'Set or Change Password')}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const nextPass = suggestStrongPassword(16);
                    setEditNewPassword(nextPass);
                    setEditConfirmPassword(nextPass);
                    setShowEditPassword(true);
                  }}
                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-bg text-[11px] font-medium text-ink hover:border-ink cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  <span>{t('শক্তিশালী পাসওয়ার্ড', 'Suggest Strong')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-user-new-pass"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('নতুন পাসওয়ার্ড (কমপক্ষে ১২ অক্ষর) *', 'New Password (min 12 chars) *')}
                  </label>
                  <div className="relative">
                    <input
                      id="edit-user-new-pass"
                      type={showEditPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={editNewPassword}
                      onChange={(e) => setEditNewPassword(e.target.value)}
                      required
                      minLength={PASSWORD_MIN_LENGTH}
                      className={`${selectClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword((v) => !v)}
                      aria-label={showEditPassword ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 lg:right-1 lg:w-10 lg:h-10 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                    >
                      {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <Input
                  label={t('পাসওয়ার্ড নিশ্চিত করুন *', 'Confirm New Password *')}
                  type={showEditPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={editConfirmPassword}
                  onChange={(e) => setEditConfirmPassword(e.target.value)}
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                />
              </div>
              {editNewPassword.length > 0 && (
                <PasswordStrengthChecklist
                  password={editNewPassword}
                  username={editingUser.username}
                  email={editEmail}
                  locale={locale}
                />
              )}

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editMustChangePass}
                  onChange={(e) => setEditMustChangePass(e.target.checked)}
                  className="h-4 w-4 accent-ink"
                />
                <span className="text-ink">
                  {t(
                    'পরবর্তী লগইনে ইউজারকে পাসওয়ার্ড পরিবর্তনের নির্দেশ দিন',
                    'Require user to change password on next login'
                  )}
                </span>
              </label>

              {currentUserRequiresTotp && (
                <Input
                  label={t(
                    'আপনার সুপার অ্যাডমিন 2FA কোড (৬-ডিজিট) *',
                    'Your Super Admin 2FA Code (6-digit) *'
                  )}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={editAdminTotp}
                  onChange={(e) => setEditAdminTotp(e.target.value)}
                  placeholder="123456"
                  required
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => requestSecurityAction(editingUser, 'reset_password')}
                  >
                    {t('পাসওয়ার্ড রিসেট', 'Reset password')}
                  </Button>
                  {editingUser.totpEnrolled && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => requestSecurityAction(editingUser, 'reset_2fa')}
                    >
                      {t('2FA রিসেট', 'Reset 2FA')}
                    </Button>
                  )}
                </div>

                <Button type="submit" variant="primary" size="sm" isLoading={savingEditPassword}>
                  {t('পাসওয়ার্ড সেট করুন', 'Set Password')}
                </Button>
              </div>
            </form>
          </div>
        )}
      </ResponsiveSheet>
    </section>
  );
}
