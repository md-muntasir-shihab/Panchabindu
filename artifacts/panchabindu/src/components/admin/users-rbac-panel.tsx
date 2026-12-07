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
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  Unlock,
  UserPlus,
  Users,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import type {
  ImmutableAuditLogRecord,
  RoleDefinitionRecord,
  SanitizedAdminUserDTO,
} from '@/lib/admin/phase4a-service';
import type { VendorProfileRecord } from '@/lib/admin/phase4b-service';
import type {
  ModulePermissionRule,
  PermissionModuleKey,
  SystemRoleSlug,
} from '@/types/permissions';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { localizedField } from '@/lib/i18n/ui-text';
import { LocalizedText } from '@/components/ui/localized-text';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { Badge, Button, Card, EmptyState, FunctionInfoBadge, Input } from '../ui/primitives';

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
  isVendor: boolean;
  currentUserId?: string;
  currentUserRequiresTotp?: boolean;
  activeRole?: RoleDefinitionRecord;
  users: SanitizedAdminUserDTO[];
  roles: RoleDefinitionRecord[];
  vendors: VendorProfileRecord[];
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
  isVendor,
  currentUserId,
  currentUserRequiresTotp = false,
  activeRole,
  users,
  roles,
  vendors,
  auditLogs,
  createdTempCredentials,
  onCreatedTempCredentialsChange,
  onOpenSecurityReset,
  onActionFeedback,
  onRefreshWorkspace,
}: UsersRbacPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  // Create user state
  const [newUsername, setNewUsername] = React.useState('');
  const [newEmail, setNewEmail] = React.useState('');
  const [newPhone, setNewPhone] = React.useState('');
  const [newDisplayNameBn, setNewDisplayNameBn] = React.useState('');
  const [newDisplayNameEn, setNewDisplayNameEn] = React.useState('');
  const [newRoleSlug, setNewRoleSlug] =
    React.useState<SystemRoleSlug>('marketing_manager');
  const [newVendorId, setNewVendorId] = React.useState('');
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

  React.useEffect(() => {
    const matched = roles.find((r) => r.roleSlug === customRoleSlug);
    if (matched) {
      setCustomRoleNameBn(matched.nameBn);
      setCustomRoleNameEn(matched.nameEn);
      setCustomRoleMaxDiscBp(matched.maxDiscountBp);
      setCustomRoleRequire2fa(matched.require2fa);
      setCustomRoleMaskPii(matched.maskCustomerPiiForVendor);
      setMatrixDraft(extractMatrixRows(matched));
    }
  }, [customRoleSlug, roles]);

  // Edit User Drawer state
  const [editingUser, setEditingUser] = React.useState<SanitizedAdminUserDTO | null>(null);
  const [editEmail, setEditEmail] = React.useState('');
  const [editPhone, setEditPhone] = React.useState('');
  const [editDisplayNameBn, setEditDisplayNameBn] = React.useState('');
  const [editDisplayNameEn, setEditDisplayNameEn] = React.useState('');
  const [editRoleSlug, setEditRoleSlug] = React.useState<SystemRoleSlug>('marketing_manager');
  const [editVendorId, setEditVendorId] = React.useState('');
  const [editMaxDiscountBp, setEditMaxDiscountBp] = React.useState<number>(0);
  const [editMaskVendorPii, setEditMaskVendorPii] = React.useState<boolean>(false);
  const [editRequire2fa, setEditRequire2fa] = React.useState<boolean>(false);
  const [editIsActive, setEditIsActive] = React.useState<boolean>(true);
  const [savingEditUser, setSavingEditUser] = React.useState(false);

  // Set / Reset Password inside Edit User Drawer
  const [editNewPassword, setEditNewPassword] = React.useState('');
  const [editConfirmPassword, setEditConfirmPassword] = React.useState('');
  const [showEditPassword, setShowEditPassword] = React.useState(false);
  const [editMustChangePass, setEditMustChangePass] = React.useState(false);
  const [editAdminTotp, setEditAdminTotp] = React.useState('');
  const [savingEditPassword, setSavingEditPassword] = React.useState(false);
  const [quickBusyUserId, setQuickBusyUserId] = React.useState<string | null>(null);

  // Directory & audit filters
  const [userSearch, setUserSearch] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState<string>('all');
  const [auditSearch, setAuditSearch] = React.useState('');

  const openEditDrawer = (u: SanitizedAdminUserDTO) => {
    setEditingUser(u);
    setEditEmail(u.email ?? '');
    setEditPhone(u.phone ?? '');
    setEditDisplayNameBn(u.displayNameBn);
    setEditDisplayNameEn(u.displayNameEn);
    setEditRoleSlug(u.roleSlug);
    setEditVendorId(u.vendorId ?? '');
    setEditMaxDiscountBp(u.maxDiscountBp);
    setEditMaskVendorPii(u.maskCustomerPiiForVendor);
    setEditRequire2fa(u.require2fa);
    setEditIsActive(u.isActive);
    setEditNewPassword('');
    setEditConfirmPassword('');
    setEditMustChangePass(false);
    setEditAdminTotp('');
    setShowEditPassword(false);
  };

  const enrolled2faCount = React.useMemo(
    () => users.filter((u) => u.require2fa && u.totpEnrolled).length,
    [users]
  );
  const pendingGateCount = React.useMemo(
    () => users.filter((u) => u.mustChangePassword).length,
    [users]
  );

  const vendorNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const v of vendors) {
      map.set(v.vendorId, bn ? v.businessNameBn : v.businessNameEn);
    }
    return map;
  }, [vendors, bn]);

  const filteredUsers = React.useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.roleSlug !== roleFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayNameBn.toLowerCase().includes(q) ||
        u.displayNameEn.toLowerCase().includes(q) ||
        u.roleSlug.toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, roleFilter]);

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
    const customPassTrimmed = newInitialPassword.trim();
    if (newInitialPassword.length > 0 && customPassTrimmed.length < 8) {
      onActionFeedback({
        type: 'error',
        text: t('কাস্টম পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।', 'Custom password must be at least 8 characters.'),
      });
      return;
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
          vendorId: newRoleSlug === 'vendor' ? newVendorId : undefined,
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
    } finally {
      setCreatingUser(false);
    }
  };

  const handleUpdateRolePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRole(true);
    try {
      const moduleUpdates = MODULE_META.map((mod) => matrixDraft[mod.key]);
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_role_matrix',
          roleSlug: customRoleSlug,
          nameBn: customRoleNameBn,
          nameEn: customRoleNameEn.trim() || customRoleNameBn.trim(),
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
            'রোলের নাম, ডিসকাউন্ট সীমা এবং ১৮-মডিউল পারমিশন ম্যাট্রিক্স সংরক্ষিত হয়েছে।',
            'Role names, discount cap, and 18-module permission matrix saved.'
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
    } finally {
      setSavingRole(false);
    }
  };

  const handleSaveEditUserProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (editDisplayNameBn.trim().length < 2) {
      onActionFeedback({
        type: 'error',
        text: t('ইউজারের বাংলা নাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'Display name (BN) must be at least 2 characters.'),
      });
      return;
    }
    if (editRoleSlug === 'vendor' && !editVendorId) {
      onActionFeedback({
        type: 'error',
        text: t('ভেন্ডর রোলের জন্য ভেন্ডর প্রোফাইল নির্বাচন করুন।', 'Select a vendor profile for vendor role.'),
      });
      return;
    }

    setSavingEditUser(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_user_profile',
          targetUserId: editingUser.userId,
          email: editEmail.trim(),
          phone: editPhone.trim() || null,
          displayNameBn: editDisplayNameBn.trim(),
          displayNameEn: editDisplayNameEn.trim() || editDisplayNameBn.trim(),
          roleSlug: editRoleSlug,
          vendorId: editRoleSlug === 'vendor' ? editVendorId : null,
          maxDiscountBp: editMaxDiscountBp,
          maskCustomerPiiForVendor: editRoleSlug === 'vendor' ? editMaskVendorPii : false,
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
        onActionFeedback({
          type: 'error',
          text: data.errorBn ?? t('ইউজার তথ্য আপডেট হয়নি।', 'Failed to update user profile.'),
        });
        return;
      }
      if (data.user) {
        setEditingUser(data.user);
      }
      onActionFeedback({
        type: 'success',
        text: t(
          `@${editingUser.username}-এর নাম, রোল ও অনুমতি আপডেট হয়েছে।`,
          `Updated profile, role, and permissions for @${editingUser.username}.`
        ),
      });
      await onRefreshWorkspace();
    } finally {
      setSavingEditUser(false);
    }
  };

  const handleSetEditUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (editNewPassword.trim().length < 8) {
      onActionFeedback({
        type: 'error',
        text: t('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।', 'Password must be at least 8 characters.'),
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
    } finally {
      setSavingEditPassword(false);
    }
  };

  const handleQuickSecurityAction = async (
    target: SanitizedAdminUserDTO,
    action: 'reset_password' | 'reset_2fa' | 'unlock_account'
  ) => {
    if (currentUserRequiresTotp && action !== 'unlock_account') {
      onOpenSecurityReset({
        userId: target.userId,
        username: target.username,
        roleSlug: target.roleSlug,
        action,
      });
      return;
    }

    setQuickBusyUserId(target.userId);
    try {
      if (action === 'unlock_account') {
        const res = await fetch('/api/admin/workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operation: 'update_user_profile',
            targetUserId: target.userId,
            unlockAccount: true,
          }),
        });
        const data = (await res.json()) as { success?: boolean; errorBn?: string };
        if (!res.ok || !data.success) {
          onActionFeedback({
            type: 'error',
            text: data.errorBn ?? t('অ্যাকাউন্ট আনলক হয়নি।', 'Failed to unlock account.'),
          });
          return;
        }
        onActionFeedback({
          type: 'success',
          text: t(`@${target.username} আনলক করা হয়েছে।`, `@${target.username} unlocked.`),
        });
        await onRefreshWorkspace();
        return;
      }

      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'reset_user_security',
          targetUserId: target.userId,
          action,
          adminTotpCode: '',
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        oneTimeTempPassword?: string;
      };
      if (!res.ok || !data.success) {
        if (data.errorBn?.includes('TOTP')) {
          onOpenSecurityReset({
            userId: target.userId,
            username: target.username,
            roleSlug: target.roleSlug,
            action,
          });
          return;
        }
        onActionFeedback({
          type: 'error',
          text: data.errorBn ?? t('সিকিউরিটি অ্যাকশন ব্যর্থ হয়েছে।', 'Security action failed.'),
        });
        return;
      }
      if (action === 'reset_password' && data.oneTimeTempPassword) {
        onCreatedTempCredentialsChange({
          username: target.username,
          tempPassword: data.oneTimeTempPassword,
          roleSlug: target.roleSlug,
        });
        onActionFeedback({
          type: 'success',
          text: t(
            `@${target.username}-এর অস্থায়ী পাসওয়ার্ড তৈরি হয়েছে — নিচের বক্স থেকে কপি করুন।`,
            `Temporary password generated for @${target.username} — copy below.`
          ),
        });
      } else if (action === 'reset_2fa') {
        onActionFeedback({
          type: 'success',
          text: t(
            `@${target.username}-এর 2FA রিসেট সম্পন্ন হয়েছে।`,
            `2FA reset completed for @${target.username}.`
          ),
        });
      }
      await onRefreshWorkspace();
    } finally {
      setQuickBusyUserId(null);
    }
  };

  const selectClass =
    'w-full min-h-[44px] px-3 py-2 text-base md:text-xs bg-bg text-ink border border-border rounded-[var(--radius-sm)] focus:outline-none focus:border-ink';

  return (
    <section className="space-y-6">
      {/* 1. Executive Header + Active Role Context */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[var(--radius-md)] border border-border bg-surface flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 text-ink" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-ink tracking-tight flex items-center gap-2">
              <span>{t('ইউজার ও RBAC সিকিউরিটি ম্যাট্রিক্স', 'Users & RBAC Security Matrix')}</span>
              <FunctionInfoBadge
                locale={locale}
                titleBn="ইউজার অ্যাকাউন্ট, পাসওয়ার্ড, 2FA ও ১৮-মডিউল RBAC পারমিশন"
                titleEn="User Provisioning, Passwords, 2FA & 18-Module RBAC Permissions"
                descriptionBn="স্টাফ ও ভেন্ডরদের লগইন অ্যাকাউন্ট তৈরি, পাসওয়ার্ড পরিবর্তন, 2FA চালু/বন্ধ এবং কোন রোলের ইউজার কোন মডিউলে কী দেখতে বা এডিট করতে পারবে তা এখান থেকে নিয়ন্ত্রণ করা হয়।"
                descriptionEn="Manages staff and vendor login accounts, password resets, 2FA enforcement, and granular 18-module CRUD permissions per role."
                whereItWorksBn="১. নতুন ইউজার তৈরি কার্ড: স্টাফ বা ভেন্ডর ইউজার ও ওয়ান-টাইম পাসওয়ার্ড তৈরি করে। ২. ১৮-মডিউল পারমিশন ম্যাট্রিক্স: প্রতিটি রোলের Read/Create/Update/Delete অনুমতি ও ডিসকাউন্ট সীমা নির্ধারণ করে। ৩. ইউজার তালিকা: যেকোনো ইউজারের পাসওয়ার্ড সেট, অ্যাকাউন্ট আনলক বা নিষ্ক্রিয় (Off) করে।"
                whereItWorksEn="1. Create User card: provisions staff/vendor logins with custom or one-time passwords. 2. 18-Module Matrix: configures Read/Create/Update/Delete permissions and discount caps per role. 3. User Directory: edits profiles, sets passwords, unlocks, or deactivates accounts."
                onOffBehaviorBn="• ইউজার এডিট ড্রয়ারে 'সক্রিয় (Active)' সুইচ অফ (Off) করলে ওই ইউজার আর লগইন করতে পারবে না। • '2FA বাধ্যতামূলক' অন (On) করলে লগইনের সময় Google Authenticator কোড লাগবে। • 'ভেন্ডরের জন্য গ্রাহকের ফোন/ঠিকানা মাস্ক করুন' অন (On) করলে ভেন্ডর কাস্টমারের পুরো নম্বর দেখতে পাবে না (017**** দেখাবে)।"
                onOffBehaviorEn="• Turning Off 'Active' immediately blocks that user from logging in. • Turning On 'Require 2FA' enforces TOTP verification on login. • Turning On 'Mask customer phone/address for vendor' hides full customer PII (shows 017****)."
                impactBn="পুরো অ্যাডমিন ERP ও ভেন্ডর পোর্টালের সার্ভার-সাইড অ্যাক্সেস কন্ট্রোল এবং ডেটা গোপনীয়তা নিশ্চিত করে।"
                impactEn="Governs server-side access control and data privacy across the entire Admin ERP and Vendor Portal."
              />
            </h1>
            <p className="text-xs text-muted mt-1 max-w-2xl">
              {t(
                'নতুন স্টাফ ও ভেন্ডর ইউজার তৈরি, পাসওয়ার্ড সেট/রিসেট, নাম ও রোল সম্পাদনা, ১৮-মডিউল পারমিশন এবং অপরিবর্তনীয় অডিট লগ।',
                'Create staff & vendor logins, set or change passwords, edit display names & roles, manage the 18-module permission matrix, and review immutable audit logs.'
              )}
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void onRefreshWorkspace()}
          leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          {t('রিফ্রেশ', 'Refresh')}
        </Button>
      </div>

      {/* Active Role Security Banner */}
      <div className="p-3.5 border border-border rounded-[var(--radius-md)] bg-surface flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge status={isSuperAdmin ? 'success' : 'info'}>
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            <span>
              {t('সক্রিয় রোল:', 'Active Role:')}{' '}
              {localizedField(activeRole, 'nameBn', locale)}
            </span>
          </Badge>
          <span className="text-muted">
            {isSuperAdmin
              ? t(
                  'সকল কস্ট, প্ল্যাটফর্ম মার্জিন ও নেট প্রফিট দৃশ্যমান (Full Access)',
                  'All supplier costs, platform margins, and net profit visible (Full Access)'
                )
              : isVendor
                ? t(
                    'শুধুমাত্র নিজস্ব কনসাইনমেন্ট পণ্য দৃশ্যমান; গ্রাহকের ফোন/ঠিকানা মাস্কড এবং প্ল্যাটফর্ম প্রফিট লুকানো',
                    'Scoped to own consignment products; customer PII masked and platform profit hidden'
                  )
                : t(
                    'কেনা দাম (Supplier Cost) এবং প্ল্যাটফর্ম নেট প্রফিট সার্ভার থেকে লুকানো (RLS Field-Hiding Active)',
                    'Supplier cost & platform net profit stripped server-side (RLS Field-Hiding Active)'
                  )}
          </span>
        </div>
      </div>

      {/* 2. Security KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('মোট সিস্টেম ইউজার', 'Total System Users')}</span>
          <p className="text-2xl font-bold font-mono text-ink tabular-nums">
            {formatLocaleNumber(users.length, locale)}
          </p>
          <p className="text-[11px] text-muted">
            {t('নো পাবলিক সাইনআপ', 'Admin-provisioned only')}
          </p>
        </div>

        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('সক্রিয় 2FA (TOTP)', '2FA Enrolled')}</span>
          <p className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatLocaleNumber(enrolled2faCount, locale)}
          </p>
          <p className="text-[11px] text-muted">
            {t('অথেনটিকেটর সক্রিয়', 'Authenticator verified')}
          </p>
        </div>

        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('পাসওয়ার্ড রোটেশন বাকি', 'Pending Rotation')}</span>
          <p className="text-2xl font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums">
            {formatLocaleNumber(pendingGateCount, locale)}
          </p>
          <p className="text-[11px] text-muted">
            {t('প্রথম লগইনে পাসওয়ার্ড বদল বাকি', 'First-login change pending')}
          </p>
        </div>

        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('রোল ও অডিট ইভেন্ট', 'Roles & Audit Logs')}</span>
          <p className="text-2xl font-bold font-mono text-ink tabular-nums">
            {formatLocaleNumber(roles.length, locale)}{' '}
            <span className="text-sm font-normal text-muted">
              / {formatLocaleNumber(auditLogs.length, locale)}
            </span>
          </p>
          <p className="text-[11px] text-muted">
            {t('অপরিবর্তনীয় সিকিউরিটি লগ', 'Append-only audit trail')}
          </p>
        </div>
      </div>

      {/* 3. Super Admin Provisioning & 4-Role Policy + 18-Module Matrix */}
      {isSuperAdmin && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Create Staff / Vendor User */}
          <Card surface="bg" padding="md" className="xl:col-span-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'নতুন স্টাফ / ভেন্ডর ইউজার তৈরি করুন',
                    'Create Staff / Vendor User'
                  )}
                </span>
              </h2>
              <Badge status="neutral">Admin Provisioned</Badge>
            </div>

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
                    {roles.map((r) => (
                      <option key={r.roleSlug} value={r.roleSlug}>
                        {bn
                          ? `${r.nameBn} (${r.roleSlug})`
                          : `${r.nameEn} (${r.roleSlug})`}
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

              {newRoleSlug === 'vendor' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="create-user-vendor-select"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('ভেন্ডর প্রোফাইল নির্বাচন করুন *', 'Select Vendor Profile *')}
                  </label>
                  <select
                    id="create-user-vendor-select"
                    required
                    value={newVendorId}
                    onChange={(e) => setNewVendorId(e.target.value)}
                    className={selectClass}
                  >
                    <option value="">
                      {t('ভেন্ডর বেছে নিন', 'Choose vendor')}
                    </option>
                    {vendors.map((v) => (
                      <option key={v.vendorId} value={v.vendorId}>
                        {bn ? v.businessNameBn : v.businessNameEn} ({v.vendorCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Optional Custom Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="create-user-password"
                  className="block text-xs font-medium text-ink"
                >
                  {t(
                    'পাসওয়ার্ড (ঐচ্ছিক — খালি রাখলে ১-কালীন পাসওয়ার্ড তৈরি হবে)',
                    'Password (optional — leave blank for auto 1-time password)'
                  )}
                </label>
                <div className="relative">
                  <input
                    id="create-user-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newInitialPassword}
                    onChange={(e) => setNewInitialPassword(e.target.value)}
                    placeholder={t('কমপক্ষে ৮ অক্ষর...', 'Minimum 8 characters...')}
                    className={`${selectClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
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

            {createdTempCredentials && (
              <div className="p-4 border border-ink/60 rounded-[var(--radius-md)] bg-surface space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <Badge status="warning">
                    {t(
                      'শুধুমাত্র একবার প্রদর্শিত — এখনই কপি বা শেয়ার করুন',
                      'Displayed once only — copy or share now'
                    )}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted">
                    {createdTempCredentials.roleSlug}
                  </span>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] border border-border bg-bg font-mono text-ink space-y-1">
                  <p>
                    <LocalizedText source="Username:" area="admin" />{' '}
                    <strong>{createdTempCredentials.username}</strong>
                  </p>
                  <p>
                    <LocalizedText source="Temp Password:" area="admin" />{' '}
                    <strong>{createdTempCredentials.tempPassword}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `BongoConsign ERP Login\nUsername: ${createdTempCredentials.username}\nTemp Password: ${createdTempCredentials.tempPassword}`
                      );
                      setCopiedCredentials(true);
                      window.setTimeout(() => setCopiedCredentials(false), 1500);
                    }}
                    leftIcon={
                      copiedCredentials ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )
                    }
                  >
                    {copiedCredentials
                      ? t('কপি হয়েছে', 'Copied')
                      : t('কপি করুন', 'Copy Credentials')}
                  </Button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      `BongoConsign ERP Login\nUsername: ${createdTempCredentials.username}\nTemp Password: ${createdTempCredentials.tempPassword}\nলগইনের পর পাসওয়ার্ড পরিবর্তন করুন।`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink hover:border-ink font-semibold text-xs"
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('WhatsApp-এ শেয়ার', 'Share on WhatsApp')}</span>
                  </a>
                </div>
              </div>
            )}
          </Card>

          {/* 4-Role Policy & Interactive 18-Module Permission Matrix */}
          <Card surface="bg" padding="md" className="xl:col-span-7 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Lock className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'রোল পলিসি ও ১৮-মডিউল পারমিশন ম্যাট্রিক্স',
                    'Role Policies & 18-Module Permission Matrix'
                  )}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="১৮-মডিউল পারমিশন ম্যাট্রিক্স (Read / Create / Update / Delete)"
                  titleEn="18-Module Permission Matrix (Read / Create / Update / Delete)"
                  descriptionBn="প্রতিটি সিস্টেম রোলের (মার্কেটিং ম্যানেজার, প্যাকেজিং ম্যানেজার, ভেন্ডর, সুপার অ্যাডমিন) জন্য ১৮টি মডিউলের কোনটিতে কী ক্ষমতা থাকবে তা টিক চিহ্ন দিয়ে নির্ধারণ করার টেবিল।"
                  descriptionEn="Configures granular Read, Create, Update, and Delete capabilities across all 18 ERP modules for each system role."
                  whereItWorksBn="ইউজার ও RBAC প্যানেলের ডান পাশের ম্যাট্রিক্স টেবিলে এবং সার্ভারের প্রতিটি API রাউটের পারমিশন গার্ডে কাজ করে।"
                  whereItWorksEn="Operates in the RBAC Matrix card and enforces server-side permission checks on every API endpoint."
                  onOffBehaviorBn="• দেখা (Read) অফ করলে ওই রোলের ইউজার মডিউলটি দেখতেই পাবে না। • তৈরি (Create) বা আপডেট (Update) অফ করলে নতুন এন্ট্রি বা পরিবর্তন ব্লক হবে। • মুছা (Delete) অফ করলে কোনো রেকর্ড ডিলিট করতে পারবে না (অডিট লগ ও ভেন্ডর লেজার ডিলিট স্থায়ীভাবে লক করা)।"
                  onOffBehaviorEn="• Unchecking Read hides the module completely. • Unchecking Create or Update blocks new entries or edits. • Unchecking Delete prevents record deletion (Audit Logs & Vendor Ledger delete are permanently locked)."
                  impactBn="'রোল ও পারমিশন সংরক্ষণ করুন' বাটনে চাপার সাথে সাথে ওই রোলের সব ইউজারের জন্য নতুন নিয়ম কার্যকর হয়।"
                  impactEn="Clicking 'Save Role & Permissions' immediately applies the updated permissions to all users assigned to that role."
                />
              </h2>
              <Badge status="info">4-Role Strict Lock</Badge>
            </div>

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
                    onChange={(e) =>
                      setCustomRoleSlug(e.target.value as SystemRoleSlug)
                    }
                    className={selectClass}
                  >
                    {roles.map((r) => (
                      <option key={r.roleSlug} value={r.roleSlug}>
                        {bn ? `${r.nameBn} (${r.roleSlug})` : `${r.nameEn} (${r.roleSlug})`}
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

                <label className="flex items-center gap-2 cursor-pointer">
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
                </label>
              </div>

              {/* 18-Module Granular CRUD Permission Table */}
              <div className="border border-border rounded-[var(--radius-md)] overflow-x-auto bg-bg max-h-[340px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-surface border-b border-border text-[11px] font-semibold text-muted">
                    <tr>
                      <th className="p-2.5">{t('মডিউল', 'Module')}</th>
                      <th className="p-2.5 text-center">{t('দেখা (Read)', 'Read')}</th>
                      <th className="p-2.5 text-center">{t('তৈরি (Create)', 'Create')}</th>
                      <th className="p-2.5 text-center">{t('আপডেট (Update)', 'Update')}</th>
                      <th className="p-2.5 text-center">{t('মুছা (Delete)', 'Delete')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {MODULE_META.map((mod) => {
                      const row = matrixDraft[mod.key] ?? {
                        moduleKey: mod.key,
                        canRead: false,
                        canCreate: false,
                        canUpdate: false,
                        canDelete: false,
                      };
                      const lockAdminRbac =
                        customRoleSlug === 'super_admin' && mod.key === 'users_security';
                      return (
                        <tr key={mod.key} className="hover:bg-surface/50">
                          <td className="p-2.5">
                            <span className="font-medium text-ink">
                              {bn ? mod.labelBn : mod.labelEn}
                            </span>
                            <span className="ml-1.5 font-mono text-[10px] text-muted">
                              {mod.key}
                            </span>
                          </td>
                          {(['canRead', 'canCreate', 'canUpdate', 'canDelete'] as const).map(
                            (field) => {
                              const disabled =
                                (field === 'canDelete' && mod.immutableDelete) ||
                                (lockAdminRbac &&
                                  (field === 'canRead' || field === 'canUpdate'));
                              return (
                                <td key={field} className="p-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    aria-label={`${bn ? mod.labelBn : mod.labelEn} ${field}`}
                                    checked={row[field]}
                                    disabled={disabled}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setMatrixDraft((prev) => ({
                                        ...prev,
                                        [mod.key]: {
                                          ...row,
                                          [field]: checked,
                                        },
                                      }));
                                    }}
                                    className="h-4 w-4 accent-ink disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                  />
                                </td>
                              );
                            }
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-muted">
                  {t(
                    'অডিট লগ ও ভেন্ডর লেজার মুছে ফেলা স্থায়ীভাবে নিষিদ্ধ (Append-only)।',
                    'Audit logs & vendor ledger delete remain permanently blocked.'
                  )}
                </p>
                <Button type="submit" variant="primary" size="md" isLoading={savingRole}>
                  {t('রোল ও পারমিশন সংরক্ষণ করুন', 'Save Role & Permissions')}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* 4. System Users & Security Directory */}
      <Card surface="bg" padding="md" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-muted" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink">
              {t(
                'সিস্টেম ইউজার, পাসওয়ার্ড ও অ্যাক্সেস তালিকা',
                'System Users, Passwords & Access Directory'
              )}
            </h2>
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
              <option value="all">{t('সব রোল', 'All Roles')}</option>
              {roles.map((r) => (
                <option key={r.roleSlug} value={r.roleSlug}>
                  {bn ? r.nameBn : r.nameEn}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="border border-border rounded-[var(--radius-md)] overflow-x-auto bg-bg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-surface text-[11px] font-semibold text-muted">
                <th className="p-3">{t('নাম ও ইউজারনেম', 'Name & Username')}</th>
                <th className="p-3">{t('রোল ও ভেন্ডর', 'Role & Vendor')}</th>
                <th className="p-3">{t('স্ট্যাটাস ও 2FA', 'Status & 2FA')}</th>
                <th className="p-3">{t('সর্বোচ্চ ছাড়', 'Discount Cap')}</th>
                {isSuperAdmin && (
                  <th className="p-3 text-right">
                    {t('সম্পাদনা ও পাসওয়ার্ড', 'Edit & Security')}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={isSuperAdmin ? 5 : 4}
                    className="p-6 text-center text-muted"
                  >
                    {t('কোনো ইউজার পাওয়া যায়নি।', 'No matching users found.')}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isLocked = Boolean(
                    u.lockedUntilIso && Date.parse(u.lockedUntilIso) > Date.now()
                  );
                  const linkedVendorName = u.vendorId ? vendorNameById.get(u.vendorId) : null;
                  return (
                    <tr key={u.userId} className="hover:bg-surface/60 transition-colors">
                      <td className="p-3">
                        <div className="font-bold text-ink">
                          {bn ? u.displayNameBn : u.displayNameEn}
                        </div>
                        <div className="text-[11px] text-muted">
                          {bn ? u.displayNameEn : u.displayNameBn}
                        </div>
                        <div className="font-mono text-[11px] text-muted mt-0.5">
                          @{u.username}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5 break-all">
                          {u.email ? (
                            <span>{u.email}</span>
                          ) : (
                            <span className="text-warning font-medium">
                              {t('রিকভারি ইমেইল যুক্ত নেই', 'No recovery email')}
                            </span>
                          )}
                          {u.phone ? <span> · {u.phone}</span> : null}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-ink">
                          {u.roleSlug}
                        </span>
                        {linkedVendorName && (
                          <div className="text-[11px] text-muted mt-1">
                            {linkedVendorName}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1.5">
                          {!u.isActive && (
                            <Badge status="danger">{t('নিষ্ক্রিয়', 'Inactive')}</Badge>
                          )}
                          {isLocked && (
                            <Badge status="danger">{t('লকড', 'Locked')}</Badge>
                          )}
                          {u.mustChangePassword ? (
                            <Badge status="warning">
                              {t('পাসওয়ার্ড বদল বাকি', 'Rotation Pending')}
                            </Badge>
                          ) : u.require2fa && u.totpEnrolled ? (
                            <Badge status="success">{t('2FA চালু', '2FA Active')}</Badge>
                          ) : u.require2fa && !u.totpEnrolled ? (
                            <Badge status="warning">{t('2FA সেটআপ বাকি', '2FA Pending')}</Badge>
                          ) : (
                            <Badge status="neutral">{t('2FA বন্ধ', '2FA Off')}</Badge>
                          )}
                        </div>
                      </td>
                      <td className="p-3 font-mono tabular-nums text-ink">
                        {(u.maxDiscountBp / 100).toFixed(1)}%
                      </td>
                      {isSuperAdmin && (
                        <td className="p-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => openEditDrawer(u)}
                              leftIcon={<Edit3 className="w-3 h-3" aria-hidden="true" />}
                            >
                              {t('এডিট / পাসওয়ার্ড', 'Edit / Password')}
                            </Button>

                            {(isLocked || u.failedLoginAttempts > 0) && (
                              <Button
                                variant="outline"
                                size="sm"
                                isLoading={quickBusyUserId === u.userId}
                                onClick={() => void handleQuickSecurityAction(u, 'unlock_account')}
                                leftIcon={<Unlock className="w-3 h-3" aria-hidden="true" />}
                              >
                                {t('আনলক', 'Unlock')}
                              </Button>
                            )}

                            <Button
                              variant="outline"
                              size="sm"
                              isLoading={quickBusyUserId === u.userId}
                              onClick={() => void handleQuickSecurityAction(u, 'reset_password')}
                              leftIcon={<KeyRound className="w-3 h-3" aria-hidden="true" />}
                            >
                              {t('টেম্প পাসওয়ার্ড', 'Temp Pass')}
                            </Button>

                            {u.totpEnrolled && (
                              <Button
                                variant="outline"
                                size="sm"
                                isLoading={quickBusyUserId === u.userId}
                                onClick={() => void handleQuickSecurityAction(u, 'reset_2fa')}
                              >
                                {t('2FA রিসেট', 'Reset 2FA')}
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 5. Immutable Append-Only Audit Log Viewer */}
      <Card surface="bg" padding="md" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="w-4 h-4 text-muted" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink">
              {t(
                'অপরিবর্তনীয় অডিট লগ (Immutable Append-Only Audit Log)',
                'Immutable Append-Only Audit Log'
              )}
            </h2>
            <Badge status="info">
              <LocalizedText source="DELETE / UPDATE BLOCKED" area="admin" />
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

        {filteredAuditLogs.length === 0 ? (
          <EmptyState
            title={t('কোনো অডিট লগ পাওয়া যায়নি', 'No matching audit logs')}
            description={t(
              'সার্চ ফিল্টার পরিবর্তন করে পুনরায় দেখুন।',
              'Adjust your search filter to see audit events.'
            )}
          />
        ) : (
          <div className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-surface text-xs max-h-[420px] overflow-y-auto">
            {filteredAuditLogs.map((log) => (
              <div
                key={log.id}
                className="p-3.5 bg-bg flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-ink">
                      {log.actionCode}
                    </span>
                    <span className="text-ink">{log.summaryBn}</span>
                  </div>
                </div>
                <div className="font-mono text-muted text-[11px] tabular-nums shrink-0">
                  @{log.actorUsername} ({log.actorRole}) ·{' '}
                  {formatLocaleDateTime(log.createdAt, locale)}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 6. Edit User Profile, Role, Permissions & Password Drawer */}
      <ResponsiveSheet
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open) setEditingUser(null);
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
            ? `${editingUser.displayNameBn} (${editingUser.roleSlug})`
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
                  label={t('ইমেইল (পাসওয়ার্ড রিসেট) *', 'Email (password recovery) *')}
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="staff@example.com"
                  required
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
                    {roles.map((r) => (
                      <option key={r.roleSlug} value={r.roleSlug}>
                        {bn ? `${r.nameBn} (${r.roleSlug})` : `${r.nameEn} (${r.roleSlug})`}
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

              {editRoleSlug === 'vendor' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-user-vendor-select"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('ভেন্ডর প্রোফাইল *', 'Linked Vendor Profile *')}
                  </label>
                  <select
                    id="edit-user-vendor-select"
                    required
                    value={editVendorId}
                    onChange={(e) => setEditVendorId(e.target.value)}
                    className={selectClass}
                  >
                    <option value="">{t('ভেন্ডর বেছে নিন', 'Choose vendor')}</option>
                    {vendors.map((v) => (
                      <option key={v.vendorId} value={v.vendorId}>
                        {bn ? v.businessNameBn : v.businessNameEn} ({v.vendorCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}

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

                {editRoleSlug === 'vendor' && (
                  <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={editMaskVendorPii}
                      onChange={(e) => setEditMaskVendorPii(e.target.checked)}
                      className="h-4 w-4 accent-ink"
                    />
                    <span className="text-ink">
                      {t(
                        'গ্রাহকের ফোন ও ঠিকানা ভেন্ডরের কাছে মাস্ক করুন',
                        'Mask customer phone/address from this vendor'
                      )}
                    </span>
                  </label>
                )}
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
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-muted" aria-hidden="true" />
                  <span>{t('নতুন পাসওয়ার্ড সেট / পরিবর্তন করুন', 'Set or Change Password')}</span>
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-user-new-pass"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর) *', 'New Password (min 8 chars) *')}
                  </label>
                  <div className="relative">
                    <input
                      id="edit-user-new-pass"
                      type={showEditPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={editNewPassword}
                      onChange={(e) => setEditNewPassword(e.target.value)}
                      required
                      minLength={8}
                      className={`${selectClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword((v) => !v)}
                      aria-label={showEditPassword ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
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
                  minLength={8}
                />
              </div>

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
                    onClick={() => void handleQuickSecurityAction(editingUser, 'reset_password')}
                  >
                    {t('১-কালীন টেম্প পাসওয়ার্ড তৈরি', 'Generate 1-Time Temp Pass')}
                  </Button>
                  {editingUser.totpEnrolled && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleQuickSecurityAction(editingUser, 'reset_2fa')}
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
