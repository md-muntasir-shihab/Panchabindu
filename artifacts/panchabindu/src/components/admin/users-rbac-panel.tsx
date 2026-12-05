'use client';

import * as React from 'react';
import {
  Check,
  Copy,
  FileText,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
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
import type { SystemRoleSlug } from '@/types/permissions';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { localizedField } from '@/lib/i18n/ui-text';
import { LocalizedText } from '@/components/ui/localized-text';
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
  action: 'reset_password' | 'reset_2fa';
}

export interface UsersRbacPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  isVendor: boolean;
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

export function UsersRbacPanel({
  locale,
  isSuperAdmin,
  isVendor,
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
  const [newDisplayNameBn, setNewDisplayNameBn] = React.useState('');
  const [newRoleSlug, setNewRoleSlug] =
    React.useState<SystemRoleSlug>('marketing_manager');
  const [newVendorId, setNewVendorId] = React.useState('');
  const [newMaxDiscountBp, setNewMaxDiscountBp] = React.useState<number>(1000);
  const [creatingUser, setCreatingUser] = React.useState(false);
  const [copiedCredentials, setCopiedCredentials] = React.useState(false);

  // Role policy editor state
  const [customRoleSlug, setCustomRoleSlug] =
    React.useState<SystemRoleSlug>('marketing_manager');
  const [customRoleNameBn, setCustomRoleNameBn] =
    React.useState('মার্কেটিং ম্যানেজার');
  const [customRoleMaxDiscBp, setCustomRoleMaxDiscBp] = React.useState<number>(1000);
  const [savingRole, setSavingRole] = React.useState(false);

  // Directory & audit filters
  const [userSearch, setUserSearch] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState<string>('all');
  const [auditSearch, setAuditSearch] = React.useState('');

  React.useEffect(() => {
    const matched = roles.find((r) => r.roleSlug === customRoleSlug);
    if (matched) {
      setCustomRoleNameBn(matched.nameBn);
      setCustomRoleMaxDiscBp(matched.maxDiscountBp);
    }
  }, [customRoleSlug, roles]);

  const enrolled2faCount = React.useMemo(
    () => users.filter((u) => u.require2fa && u.totpEnrolled).length,
    [users]
  );
  const pendingGateCount = React.useMemo(
    () => users.filter((u) => u.mustChangePassword).length,
    [users]
  );

  const filteredUsers = React.useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.roleSlug !== roleFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayNameBn.toLowerCase().includes(q) ||
        u.displayNameEn.toLowerCase().includes(q) ||
        u.roleSlug.toLowerCase().includes(q)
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
    setCreatingUser(true);
    onCreatedTempCredentialsChange(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'create_user',
          username: newUsername,
          displayNameBn: newDisplayNameBn,
          displayNameEn: newDisplayNameBn,
          roleSlug: newRoleSlug,
          vendorId: newRoleSlug === 'vendor' ? newVendorId : undefined,
          maxDiscountBp: newMaxDiscountBp,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        user?: SanitizedAdminUserDTO;
        oneTimeTempPassword?: string;
      };
      if (!res.ok || !data.success || !data.oneTimeTempPassword) {
        onActionFeedback({
          type: 'error',
          text:
            data.errorBn ??
            t('ইউজার তৈরি করা যায়নি।', 'Failed to create user.'),
        });
      } else {
        onCreatedTempCredentialsChange({
          username: data.user!.username,
          tempPassword: data.oneTimeTempPassword,
          roleSlug: data.user!.roleSlug,
        });
        setNewUsername('');
        setNewDisplayNameBn('');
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
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_role_matrix',
          roleSlug: customRoleSlug,
          nameBn: customRoleNameBn,
          nameEn: customRoleNameBn,
          maxDiscountBp: customRoleMaxDiscBp,
          maskCustomerPiiForVendor: customRoleSlug === 'vendor',
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
      };
      if (data.success) {
        onActionFeedback({
          type: 'success',
          text: t(
            'সিস্টেম রোলের পলিসি ও ছাড় সীমা সংরক্ষিত হয়েছে।',
            'Role policy and discount cap saved.'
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
            <h1 className="text-lg sm:text-xl font-bold text-ink tracking-tight">
              {t('ইউজার ও RBAC সিকিউরিটি ম্যাট্রিক্স', 'Users & RBAC Security Matrix')}
            </h1>
            <p className="text-xs text-muted mt-1 max-w-2xl">
              {t(
                'সুপার অ্যাডমিন থেকে নতুন ইউজার তৈরি (ওয়ান-টাইম টেম্পোরারি পাসওয়ার্ডসহ), 2FA রিসেট, ৪-রোল পলিসি এবং অপরিবর্তনীয় অডিট লগ।',
                'Provision staff & vendor accounts with one-time passwords, manage 2FA resets, configure the 4-role policy matrix, and inspect immutable audit logs.'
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
          <span className="text-xs text-muted">{t('ফার্স্ট-লগইন বাকি', 'Pending First-Login')}</span>
          <p className="text-2xl font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums">
            {formatLocaleNumber(pendingGateCount, locale)}
          </p>
          <p className="text-[11px] text-muted">
            {t('পাসওয়ার্ড পরিবর্তন অপেক্ষমাণ', 'Password rotation required')}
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

      {/* 3. Super Admin Provisioning & 4-Role Policy Editor */}
      {isSuperAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Create Staff / Vendor User */}
          <Card surface="bg" padding="md" className="lg:col-span-6 space-y-4">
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
              <Badge status="neutral">No Public Signup</Badge>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t(
                    'ইউজারনেম (ছোট হাতের ইংরেজি) *',
                    'Username (lowercase) *'
                  )}
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="staff_rahim"
                  required
                />
                <Input
                  label={t('পূর্ণ নাম (Display Name) *', 'Full Name (Display Name) *')}
                  value={newDisplayNameBn}
                  onChange={(e) => setNewDisplayNameBn(e.target.value)}
                  placeholder={t('রহিম উদ্দিন', 'Rahim Uddin')}
                  required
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
                    'সর্বোচ্চ ছাড় সীমা (Basis Points, 1000 = 10%)',
                    'Max Discount Cap (Basis Points, 1000 = 10%)'
                  )}
                  type="number"
                  value={String(newMaxDiscountBp)}
                  onChange={(e) =>
                    setNewMaxDiscountBp(Number(e.target.value) || 0)
                  }
                />
              </div>

              {newRoleSlug === 'vendor' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="create-user-vendor-select"
                    className="block text-xs font-medium text-ink"
                  >
                    {t('ভেন্ডর নির্বাচন করুন *', 'Select Vendor *')}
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
                        {bn ? v.businessNameBn : v.businessNameEn}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <Button type="submit" variant="primary" size="md" isLoading={creatingUser}>
                {t(
                  'ইউজার তৈরি ও ওয়ান-টাইম পাসওয়ার্ড জেনারেট করুন',
                  'Create User & Generate Temp Password'
                )}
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
                      `BongoConsign ERP Login\nUsername: ${createdTempCredentials.username}\nTemp Password: ${createdTempCredentials.tempPassword}\nপ্রথম লগইনে পাসওয়ার্ড পরিবর্তন করুন। 2FA আপনার নিরাপত্তা সেটিংসে চালু করা যায়।`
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

          {/* 4-Role Policy & Discount Cap Editor + Live Matrix */}
          <Card surface="bg" padding="md" className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Lock className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    '৪টি অনুমোদিত সিস্টেম রোল ও ডিসকাউন্ট ক্যাপ',
                    '4 Authorized System Roles & Discount Caps'
                  )}
                </span>
              </h2>
              <Badge status="info">4-Role Strict Lock</Badge>
            </div>

            <form onSubmit={handleUpdateRolePolicy} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="rbac-role-slug-select"
                    className="block text-xs font-medium text-ink"
                  >
                    {t(
                      'অনুমোদিত সিস্টেম রোল *',
                      'Authorized Role *'
                    )}
                  </label>
                  <select
                    id="rbac-role-slug-select"
                    value={customRoleSlug}
                    onChange={(e) =>
                      setCustomRoleSlug(e.target.value as SystemRoleSlug)
                    }
                    className={selectClass}
                  >
                    <option value="marketing_manager">
                      {t(
                        'marketing_manager (মার্কেটিং ম্যানেজার)',
                        'marketing_manager (Marketing Manager)'
                      )}
                    </option>
                    <option value="packaging_manager">
                      {t(
                        'packaging_manager (প্যাকেজিং ম্যানেজার)',
                        'packaging_manager (Packaging Manager)'
                      )}
                    </option>
                    <option value="vendor">
                      {t(
                        'vendor (ভেন্ডর / সাপ্লায়ার)',
                        'vendor (Vendor / Supplier)'
                      )}
                    </option>
                    <option value="super_admin">
                      {t(
                        'super_admin (সুপার অ্যাডমিন)',
                        'super_admin (Super Admin)'
                      )}
                    </option>
                  </select>
                </div>

                <Input
                  label={t('রোলের বাংলা নাম *', 'Role Name (BN) *')}
                  value={customRoleNameBn}
                  onChange={(e) => setCustomRoleNameBn(e.target.value)}
                  placeholder={t('মার্কেটিং ম্যানেজার', 'Marketing Manager')}
                  required
                />
              </div>

              <Input
                label={t(
                  'সর্বোচ্চ অনুমোদিত ডিসকাউন্ট (Basis Points)',
                  'Max Authorized Discount (Basis Points)'
                )}
                type="number"
                value={String(customRoleMaxDiscBp)}
                onChange={(e) =>
                  setCustomRoleMaxDiscBp(Number(e.target.value) || 0)
                }
              />

              <Button type="submit" variant="outline" size="md" isLoading={savingRole}>
                {t('রোল পলিসি আপডেট করুন', 'Update Role Policy')}
              </Button>
            </form>

            {/* Compact 4-Role Policy Matrix Overview */}
            {roles.length > 0 && (
              <div className="border-t border-border pt-3 space-y-2">
                <p className="text-[11px] font-semibold text-muted uppercase tracking-wide">
                  {t('সক্রিয় রোল ম্যাট্রিক্স', 'Active Role Matrix')}
                </p>
                <div className="divide-y divide-border border border-border rounded-[var(--radius-sm)] bg-surface text-xs">
                  {roles.map((r) => (
                    <div
                      key={r.roleSlug}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-ink">
                          {bn ? r.nameBn : r.nameEn}
                        </span>
                        <span className="ml-2 font-mono text-[11px] text-muted">
                          {r.roleSlug}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                        <span className="text-ink tabular-nums">
                          Max {(r.maxDiscountBp / 100).toFixed(1)}%
                        </span>
                        {r.roleSlug === 'vendor' && (
                          <Badge status="info">PII Masked</Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 4. System Users & 2FA Status Directory */}
      <Card surface="bg" padding="md" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-muted" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink">
              {t(
                'সিস্টেম ইউজার ও ২এফএ স্ট্যাটাস তালিকা',
                'System Users & 2FA Status Directory'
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
                className="w-full sm:w-52 min-h-[40px] pl-8 pr-3 py-1.5 text-base md:text-xs bg-surface text-ink border border-border rounded-[var(--radius-sm)] focus:outline-none focus:border-ink"
              />
            </div>

            <select
              aria-label={t('রোল দিয়ে ফিল্টার', 'Filter by role')}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 text-base md:text-xs bg-surface text-ink border border-border rounded-[var(--radius-sm)] focus:outline-none focus:border-ink"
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
                <th className="p-3">{t('ইউজারনেম ও নাম', 'Username & Name')}</th>
                <th className="p-3">{t('রোল', 'Role')}</th>
                <th className="p-3">
                  <LocalizedText source="First-Login / 2FA Gate" area="admin" />
                </th>
                <th className="p-3">{t('সর্বোচ্চ ছাড় সীমা', 'Max Discount Cap')}</th>
                {isSuperAdmin && (
                  <th className="p-3 text-right">
                    {t('সিকিউরিটি অ্যাকশন', 'Security Actions')}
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
                filteredUsers.map((u) => (
                  <tr key={u.userId} className="hover:bg-surface/60 transition-colors">
                    <td className="p-3">
                      <div className="font-bold text-ink">
                        {bn ? u.displayNameBn : u.displayNameEn}
                      </div>
                      <div className="font-mono text-[11px] text-muted">
                        @{u.username} ({u.internalEmailAlias})
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-ink">
                        {u.roleSlug}
                      </span>
                    </td>
                    <td className="p-3">
                      {u.mustChangePassword ? (
                        <Badge status="warning">
                          <LocalizedText source="First-Login Gate Pending" area="admin" />
                        </Badge>
                      ) : u.require2fa && u.totpEnrolled ? (
                        <Badge status="success">
                          <LocalizedText source="2FA Enrolled & Active" area="admin" />
                        </Badge>
                      ) : (
                        <Badge status="neutral">{t('2FA বন্ধ', '2FA Off')}</Badge>
                      )}
                    </td>
                    <td className="p-3 font-mono tabular-nums text-ink">
                      {(u.maxDiscountBp / 100).toFixed(1)}%
                    </td>
                    {isSuperAdmin && (
                      <td className="p-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onOpenSecurityReset({
                                userId: u.userId,
                                username: u.username,
                                roleSlug: u.roleSlug,
                                action: 'reset_password',
                              })
                            }
                            leftIcon={<KeyRound className="w-3 h-3" aria-hidden="true" />}
                          >
                            {t('পাসওয়ার্ড রিসেট', 'Reset password')}
                          </Button>
                          {u.require2fa && u.totpEnrolled && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                onOpenSecurityReset({
                                  userId: u.userId,
                                  username: u.username,
                                  roleSlug: u.roleSlug,
                                  action: 'reset_2fa',
                                })
                              }
                            >
                              <LocalizedText source="2FA রিসেট" area="admin" />
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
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
              className="w-full sm:w-56 min-h-[40px] pl-8 pr-3 py-1.5 text-base md:text-xs bg-surface text-ink border border-border rounded-[var(--radius-sm)] focus:outline-none focus:border-ink"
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
    </section>
  );
}
