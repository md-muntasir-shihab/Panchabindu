'use client';

import * as React from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UserCog,
  X,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';
import type { CustomerAddressType, CustomerSavedAddress } from '@/types/domain';
import type { ProductReviewRecord } from '@/lib/db/repository';
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import {
  BD_DISTRICTS,
  getDistrictById,
  getUpazilaById,
  getUpazilasByDistrict,
} from '@/lib/geo/bd-geocode';
import { Button } from '../ui/primitives';
import type { ContactOrder } from './customer-az-profile-view';

export interface AdminCustomerAccountSummary {
  customerId: string;
  customerPublicId: string;
  fullName: string;
  phone: string;
  email: string | null;
  accountStatus: 'active' | 'suspended' | 'blocked';
  mustChangePassword: boolean;
  totpEnabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastPhoneChangedAt: string | null;
  savedAddresses: CustomerSavedAddress[];
  reviews: ProductReviewRecord[];
}

export interface AdminGuestCustomerProfileSummary {
  profileKey: string;
  phone: string;
  previousPhones: string[];
  fullName: string;
  email: string | null;
  alternatePhone: string | null;
  savedAddresses: CustomerSavedAddress[];
  updatedAt: string;
}

export interface CustomerAdminControlsProps {
  account: AdminCustomerAccountSummary | null;
  guestProfile?: AdminGuestCustomerProfileSummary | null;
  guestPhone?: string | null;
  guestInitialName?: string;
  guestInitialEmail?: string | null;
  orders: ContactOrder[];
  locale: 'bn' | 'en';
  actorRole?: string;
  isSuperAdmin: boolean;
  returnWindowHours?: number;
  onRefreshWorkspace?: () => Promise<void>;
}

const ADDRESS_TYPE_LABELS: Record<string, { bn: string; en: string }> = {
  home: { bn: 'বাসা', en: 'Home' },
  office: { bn: 'অফিস', en: 'Office' },
  business: { bn: 'ব্যবসা', en: 'Business' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

export function CustomerAdminControls({
  account,
  guestProfile = null,
  guestPhone = null,
  guestInitialName = '',
  guestInitialEmail = null,
  orders,
  locale,
  actorRole,
  isSuperAdmin,
  returnWindowHours = 24,
  onRefreshWorkspace,
}: CustomerAdminControlsProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const role = actorRole || (isSuperAdmin ? 'super_admin' : '');
  const canEditIdentity = isSuperAdmin || ['admin', 'customer_support'].includes(role);
  const canManageStatus = isSuperAdmin || role === 'admin';
  const canOverrideOtp = isSuperAdmin || role === 'admin';
  const canOverrideReturn =
    isSuperAdmin || ['admin', 'customer_support', 'order_manager'].includes(role);
  const canSettleRefund = isSuperAdmin || ['admin', 'finance_manager'].includes(role);
  const canModerateReviews =
    isSuperAdmin || ['admin', 'customer_support', 'marketing_manager'].includes(role);

  const resolvedGuestPhone = !account ? (guestProfile?.phone || guestPhone || '').trim() : '';

  const [busy, setBusy] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Registered Identity Edit state (OTP-verified phone change + email + admin override)
  const [editName, setEditName] = React.useState(account?.fullName ?? '');
  const [editPhone, setEditPhone] = React.useState(account?.phone ?? '');
  const [editEmail, setEditEmail] = React.useState(account?.email ?? '');
  const [skipOtpOverride, setSkipOtpOverride] = React.useState(false);
  const [editReason, setEditReason] = React.useState('');
  const [phoneOtpCode, setPhoneOtpCode] = React.useState('');
  const [otpSentForPhone, setOtpSentForPhone] = React.useState<string | null>(null);
  const [sandboxOtpPreview, setSandboxOtpPreview] = React.useState<string | null>(null);

  // Guest Profile Edit & Promote state
  const [gName, setGName] = React.useState(guestProfile?.fullName || guestInitialName || '');
  const [gPhone, setGPhone] = React.useState(resolvedGuestPhone);
  const [gEmail, setGEmail] = React.useState(guestProfile?.email ?? guestInitialEmail ?? '');
  const [gAltPhone, setGAltPhone] = React.useState(guestProfile?.alternatePhone ?? '');
  const [gReason, setGReason] = React.useState('');
  const [showPromoteForm, setShowPromoteForm] = React.useState(false);
  const [promoteTempPass, setPromoteTempPass] = React.useState('');
  const [promoteReason, setPromoteReason] = React.useState('');
  const [promotedCredentialBanner, setPromotedCredentialBanner] = React.useState<{
    customerPublicId: string;
    phone: string;
    oneTimePassword: string;
  } | null>(null);

  // Password Reset state
  const [tempPassword, setTempPassword] = React.useState('');
  const [resetReason, setResetReason] = React.useState('');

  // Status & 2FA state
  const [nextStatus, setNextStatus] = React.useState<'active' | 'suspended' | 'blocked'>(
    account?.accountStatus ?? 'active',
  );
  const [statusReason, setStatusReason] = React.useState('');
  const [disable2faReason, setDisable2faReason] = React.useState('');

  // Return Window Hours (Global)
  const [windowHoursInput, setWindowHoursInput] = React.useState(String(returnWindowHours));

  // Per-order Return Override & Refund Settlement state
  const [selectedOrderNo, setSelectedOrderNo] = React.useState(orders[0]?.orderNo ?? '');
  const [overrideReason, setOverrideReason] = React.useState('');
  const [refundTaka, setRefundTaka] = React.useState('');
  const [courierDeductionTaka, setCourierDeductionTaka] = React.useState('0');
  const [refundReason, setRefundReason] = React.useState('');

  // Saved Multi-Address Editor state
  const [editingAddrId, setEditingAddrId] = React.useState<string | 'new' | null>(null);
  const [addrType, setAddrType] = React.useState<CustomerAddressType>('home');
  const [addrLabel, setAddrLabel] = React.useState('');
  const [addrRecipientName, setAddrRecipientName] = React.useState('');
  const [addrDeliveryPhone, setAddrDeliveryPhone] = React.useState('');
  const [addrDistrictId, setAddrDistrictId] = React.useState<number>(47);
  const [addrUpazilaId, setAddrUpazilaId] = React.useState<number>(365);
  const [addrPostCode, setAddrPostCode] = React.useState('');
  const [addrStreet, setAddrStreet] = React.useState('');
  const [addrLandmark, setAddrLandmark] = React.useState('');
  const [addrIsDefault, setAddrIsDefault] = React.useState(false);
  const [addrReason, setAddrReason] = React.useState('');

  React.useEffect(() => {
    setEditName(account?.fullName ?? '');
    setEditPhone(account?.phone ?? '');
    setEditEmail(account?.email ?? '');
    setSkipOtpOverride(false);
    setEditReason('');
    setPhoneOtpCode('');
    setOtpSentForPhone(null);
    setSandboxOtpPreview(null);
    setNextStatus(account?.accountStatus ?? 'active');
    setStatusReason('');
    setDisable2faReason('');
    setTempPassword('');
    setResetReason('');
    setEditingAddrId(null);
  }, [account?.customerId, account?.fullName, account?.phone, account?.email, account?.accountStatus]);

  React.useEffect(() => {
    setGName(guestProfile?.fullName || guestInitialName || '');
    setGPhone(resolvedGuestPhone);
    setGEmail(guestProfile?.email ?? guestInitialEmail ?? '');
    setGAltPhone(guestProfile?.alternatePhone ?? '');
    setGReason('');
    setPromoteReason('');
    setPromoteTempPass('');
  }, [
    resolvedGuestPhone,
    guestProfile?.fullName,
    guestProfile?.email,
    guestProfile?.alternatePhone,
    guestInitialName,
    guestInitialEmail,
  ]);

  React.useEffect(() => {
    setWindowHoursInput(String(returnWindowHours));
  }, [returnWindowHours]);

  React.useEffect(() => {
    if (!selectedOrderNo && orders[0]?.orderNo) {
      setSelectedOrderNo(orders[0].orderNo);
    }
  }, [orders, selectedOrderNo]);

  const phoneChanged = Boolean(
    account && editPhone.trim().replace(/\D/g, '') !== account.phone.trim().replace(/\D/g, ''),
  );

  const postWorkspace = async (
    key: string,
    payload: Record<string, unknown>,
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> => {
    setBusy(key);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { ok: res.ok && data.success === true, status: res.status, data };
    } catch {
      return {
        ok: false,
        status: 0,
        data: { errorBn: t('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।', 'Server connection failed.') },
      };
    } finally {
      setBusy(null);
    }
  };

  const handleRequestPhoneOtp = async () => {
    if (!account) return;
    const res = await postWorkspace('phone_otp', {
      operation: 'admin_request_customer_phone_otp',
      customerId: account.customerId,
      newPhone: editPhone.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('ওটিপি পাঠানো যায়নি।', 'Failed to send verification OTP.'),
      });
      return;
    }
    setOtpSentForPhone(editPhone.trim());
    setSandboxOtpPreview(
      typeof res.data.sandboxOtpCode === 'string' ? res.data.sandboxOtpCode : null,
    );
    setNotice({
      tone: 'success',
      text: t(
        `নতুন নম্বর (${editPhone.trim()}) যাচাইয়ের জন্য ওটিপি পাঠানো হয়েছে (${String(res.data.channelUsed ?? 'sms').toUpperCase()})।`,
        `Verification OTP sent for ${editPhone.trim()} via ${String(res.data.channelUsed ?? 'sms').toUpperCase()}.`,
      ),
    });
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    const useOverride = phoneChanged && canOverrideOtp && skipOtpOverride;
    const res = await postWorkspace('save_identity', {
      operation: 'admin_update_customer_identity',
      customerId: account.customerId,
      fullName: editName.trim(),
      phone: editPhone.trim(),
      email: editEmail.trim() || null,
      ...(phoneChanged && !useOverride ? { otpCode: phoneOtpCode.trim() } : {}),
      ...(useOverride ? { skipOtpOverride: true } : {}),
      reasonBn: editReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('তথ্য আপডেট ব্যর্থ হয়েছে।', 'Could not update customer identity.'),
      });
      return;
    }
    setEditReason('');
    setPhoneOtpCode('');
    setSkipOtpOverride(false);
    setOtpSentForPhone(null);
    setSandboxOtpPreview(null);
    setNotice({
      tone: 'success',
      text: t(
        `গ্রাহক ${account.customerPublicId}-এর তথ্য স্থায়ী আইডি অপরিবর্তিত রেখে আপডেট ও অডিট লগ সম্পন্ন হয়েছে।`,
        `Customer ${account.customerPublicId} updated under the same permanent ID and audit-logged.`,
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleSaveGuestProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedGuestPhone) return;
    const res = await postWorkspace('save_guest', {
      operation: 'admin_upsert_guest_customer_profile',
      currentPhone: resolvedGuestPhone,
      fullName: gName.trim() || undefined,
      phone: gPhone.trim() || undefined,
      email: gEmail.trim() || null,
      alternatePhone: gAltPhone.trim() || null,
      reasonBn: gReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text: String(res.data.errorBn || '') || t('গেস্ট প্রোফাইল সেভ হয়নি।', 'Failed to save guest profile.'),
      });
      return;
    }
    setGReason('');
    setNotice({
      tone: 'success',
      text: t(
        'গেস্ট গ্রাহকের প্রোফাইল আপডেট হয়েছে (পূর্বের অর্ডার অপরিবর্তিত)।',
        'Guest profile updated (historical orders preserved).',
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handlePromoteGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedGuestPhone) return;
    const res = await postWorkspace('promote_guest', {
      operation: 'admin_register_guest_customer',
      guestPhone: resolvedGuestPhone,
      fullName: gName.trim(),
      phone: gPhone.trim() || resolvedGuestPhone,
      email: gEmail.trim() || null,
      ...(promoteTempPass.trim() ? { temporaryPassword: promoteTempPass.trim() } : {}),
      reasonBn: promoteReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text: String(res.data.errorBn || '') || t('অ্যাকাউন্ট তৈরি করা যায়নি।', 'Could not promote guest to registered account.'),
      });
      return;
    }
    const created = res.data.customer as { customerPublicId?: string; phone?: string } | undefined;
    const oneTimePassword =
      typeof res.data.oneTimeTemporaryPassword === 'string' ? res.data.oneTimeTemporaryPassword : '';
    if (created?.customerPublicId) {
      setPromotedCredentialBanner({
        customerPublicId: created.customerPublicId,
        phone: created.phone || gPhone.trim() || resolvedGuestPhone,
        oneTimePassword,
      });
    }
    setShowPromoteForm(false);
    setPromoteTempPass('');
    setPromoteReason('');
    setNotice({
      tone: 'success',
      text: t(
        `গেস্ট গ্রাহককে স্থায়ী অ্যাকাউন্টে (${created?.customerPublicId ?? 'USER'}) রূপান্তর করা হয়েছে।`,
        `Guest promoted to permanent account (${created?.customerPublicId ?? 'USER'}).`,
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    const res = await postWorkspace('reset_pwd', {
      operation: 'admin_reset_customer_password',
      customerId: account.customerId,
      temporaryPassword: tempPassword,
      reasonBn: resetReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে।', 'Password reset failed.'),
      });
      return;
    }
    setTempPassword('');
    setResetReason('');
    setNotice({
      tone: 'success',
      text: t(
        'অস্থায়ী পাসওয়ার্ড সেট করা হয়েছে এবং সকল সেশন লগআউট হয়েছে। পরবর্তী লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক।',
        'Temporary password set and active sessions revoked. Customer must change password on next login.',
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleUpdateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    const res = await postWorkspace('set_status', {
      operation: 'admin_set_customer_status',
      customerId: account.customerId,
      accountStatus: nextStatus,
      reasonBn: statusReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।', 'Status update failed.'),
      });
      return;
    }
    setStatusReason('');
    setNotice({
      tone: 'success',
      text: t(
        `গ্রাহক অ্যাকাউন্ট স্ট্যাটাস "${nextStatus}" হিসেবে সেভ হয়েছে।`,
        `Customer account status updated to "${nextStatus}".`,
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    const res = await postWorkspace('disable_2fa', {
      operation: 'admin_disable_customer_2fa',
      customerId: account.customerId,
      reasonBn: disable2faReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('2FA বন্ধ করা যায়নি।', 'Failed to disable 2FA.'),
      });
      return;
    }
    setDisable2faReason('');
    setNotice({
      tone: 'success',
      text: t(
        'গ্রাহকের 2FA নিষ্ক্রিয় করা হয়েছে এবং নিরাপত্তার জন্য গ্রাহককে জানানো হয়েছে।',
        'Customer 2FA disabled and security alert dispatched.',
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleSaveReturnWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    const hours = Number(windowHoursInput);
    const res = await postWorkspace('return_window', {
      operation: 'admin_update_return_window_hours',
      returnWindowHours: Math.round(hours),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('রিটার্ন সময়সীমা আপডেট হয়নি।', 'Failed to update return window.'),
      });
      return;
    }
    setNotice({
      tone: 'success',
      text: t(
        `গ্লোবাল রিটার্ন সময়সীমা ${Math.round(hours)} ঘণ্টা হিসেবে সেভ হয়েছে।`,
        `Global return window updated to ${Math.round(hours)} hours.`,
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleReturnOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderNo) return;
    const res = await postWorkspace('return_override', {
      operation: 'admin_set_return_window_override',
      orderNo: selectedOrderNo,
      reasonBn: overrideReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('রিটার্ন ওভাররাইড ব্যর্থ হয়েছে।', 'Return window override failed.'),
      });
      return;
    }
    setOverrideReason('');
    setNotice({
      tone: 'success',
      text: t(
        `অর্ডার ${selectedOrderNo}-এর রিটার্ন সময়সীমা বিশেষ অনুমোদনে উন্মুক্ত করা হয়েছে।`,
        `Return window override granted for order ${selectedOrderNo}.`,
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleSettleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderNo) return;
    const refundPoisha = Math.round((Number(refundTaka) || 0) * 100);
    const courierPoisha = Math.round((Number(courierDeductionTaka) || 0) * 100);
    const res = await postWorkspace('settle_refund', {
      operation: 'admin_settle_return_refund',
      orderNo: selectedOrderNo,
      refundAmountPoisha: refundPoisha,
      courierDeductionPoisha: courierPoisha,
      reasonBn: refundReason.trim(),
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('রিফান্ড নিষ্পত্তি ব্যর্থ হয়েছে।', 'Refund settlement failed.'),
      });
      return;
    }
    setRefundTaka('');
    setCourierDeductionTaka('0');
    setRefundReason('');
    setNotice({
      tone: 'success',
      text: t(
        `অর্ডার ${selectedOrderNo}-এর রিফান্ড ও কুরিয়ার কর্তন সমন্বয় এবং অডিট লগ সম্পন্ন হয়েছে।`,
        `Refund and courier deduction settled for order ${selectedOrderNo}.`,
      ),
    });
    await onRefreshWorkspace?.();
  };

  const handleModerateReview = async (
    reviewId: string,
    moderationStatus: 'approved' | 'hidden',
  ) => {
    const res = await postWorkspace(`rev:${reviewId}`, {
      operation: 'admin_moderate_customer_review',
      reviewId,
      moderationStatus,
    });
    if (!res.ok) {
      setNotice({
        tone: 'error',
        text:
          String(res.data.errorBn || '') ||
          t('রিভিউ মডারেশন ব্যর্থ হয়েছে।', 'Review moderation failed.'),
      });
      return;
    }
    setNotice({
      tone: 'success',
      text:
        moderationStatus === 'approved'
          ? t('রিভিউ অনুমোদিত ও প্রদর্শিত হয়েছে।', 'Review approved and visible.')
          : t('রিভিউ স্টোরফ্রন্ট থেকে হাইড করা হয়েছে।', 'Review hidden from storefront.'),
    });
    await onRefreshWorkspace?.();
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.tone === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
              : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 1. Registered Account Identity & OTP-Verified Name/Phone Modification */}
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <UserCog className="size-4 text-ink" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              {t(
                'স্থায়ী গ্রাহক আইডি ও অ্যাডমিন-যাচাইকৃত তথ্য পরিবর্তন',
                'Permanent Customer Identity & OTP-Verified Admin Controls',
              )}
            </h2>
          </div>
          {account && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
              <span className="rounded-md border border-emerald-700/30 bg-emerald-700/10 px-2 py-0.5 font-semibold text-emerald-900 dark:text-emerald-200">
                {account.customerPublicId}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 font-semibold ${
                  account.accountStatus === 'active'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : account.accountStatus === 'suspended'
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : 'border-rose-300 bg-rose-50 text-rose-800'
                }`}
              >
                {account.accountStatus.toUpperCase()}
              </span>
              {account.totpEnabled && (
                <span className="rounded-md border border-border bg-bg px-2 py-0.5 text-ink">
                  2FA ON
                </span>
              )}
              {account.mustChangePassword && (
                <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-800">
                  PWD RESET PENDING
                </span>
              )}
            </div>
          )}
        </div>

        {promotedCredentialBanner && (
          <div className="rounded-xl border border-emerald-400 bg-emerald-50 p-4 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100 space-y-1">
            <p className="font-semibold">
              {t('নতুন নিবন্ধিত অ্যাকাউন্ট তৈরি হয়েছে (একবারের জন্য প্রদর্শিত পাসওয়ার্ড)', 'Account Created — One-Time Credentials')}
            </p>
            <p className="font-mono">
              ID: {promotedCredentialBanner.customerPublicId} · Phone: {promotedCredentialBanner.phone}
            </p>
            {promotedCredentialBanner.oneTimePassword && (
              <p className="font-mono font-semibold">
                {t('অস্থায়ী পাসওয়ার্ড', 'Temporary Password')}: {promotedCredentialBanner.oneTimePassword}
              </p>
            )}
          </div>
        )}

        {!account ? (
          !resolvedGuestPhone ? (
            <p className="text-xs text-muted">
              {t(
                'এই যোগাযোগে কোনো বৈধ ১১ সংখ্যার মোবাইল নম্বর পাওয়া যায়নি।',
                'No valid 11-digit mobile number found for this guest contact.',
              )}
            </p>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-amber-300/70 bg-amber-50/60 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
                {t(
                  'গেস্ট চেকআউট গ্রাহক — নিবন্ধিত USER-xxxxxx অ্যাকাউন্ট না থাকলেও এখান থেকে প্রোফাইল ও ঠিকানা এডিট করতে পারবেন বা স্থায়ী অ্যাকাউন্ট তৈরি করতে পারবেন।',
                  'Guest checkout contact — edit profile/addresses below or promote to a permanent USER-xxxxxx account.',
                )}
              </div>
              {canEditIdentity && (
                <form
                  onSubmit={handleSaveGuestProfile}
                  className="space-y-3 rounded-xl border border-border bg-bg/50 p-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-muted mb-1">
                        {t('পূর্ণ নাম', 'Full Name')}
                      </label>
                      <input
                        type="text"
                        minLength={2}
                        maxLength={120}
                        value={gName}
                        onChange={(e) => setGName(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-muted mb-1">
                        {t('মোবাইল নম্বর', 'Phone Number')}
                      </label>
                      <input
                        type="tel"
                        required
                        value={gPhone}
                        onChange={(e) => setGPhone(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-muted mb-1">
                        {t('ইমেইল (ঐচ্ছিক)', 'Email (Optional)')}
                      </label>
                      <input
                        type="email"
                        value={gEmail}
                        onChange={(e) => setGEmail(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-muted mb-1">
                        {t('বিকল্প মোবাইল নম্বর (ঐচ্ছিক)', 'Alternate Phone (Optional)')}
                      </label>
                      <input
                        type="tel"
                        value={gAltPhone}
                        onChange={(e) => setGAltPhone(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('পরিবর্তনের কারণ (অডিট লগ বাধ্যতামূলক)', 'Audit Reason (Required)')}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={400}
                      value={gReason}
                      onChange={(e) => setGReason(e.target.value)}
                      placeholder={t('যেমন: কলের মাধ্যমে গ্রাহকের নাম ও ইমেইল হালনাগাদ', 'e.g. Updated contact details per customer call')}
                      className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" size="sm" variant="primary" className="min-h-[44px]" disabled={busy === 'save_guest'}>
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      {t('গেস্ট তথ্য সেভ করুন', 'Save Guest Profile')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-[44px]"
                      onClick={() => setShowPromoteForm((v) => !v)}
                    >
                      <Plus className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      {t('স্থায়ী অ্যাকাউন্টে (USER) রূপান্তর', 'Promote to USER Account')}
                    </Button>
                  </div>
                </form>
              )}

              {canEditIdentity && showPromoteForm && (
                <form
                  onSubmit={handlePromoteGuest}
                  className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50/40 p-4 dark:border-emerald-900 dark:bg-emerald-950/20"
                >
                  <p className="text-xs font-semibold text-ink">
                    {t('গেস্ট থেকে নতুন নিবন্ধিত অ্যাকাউন্ট (USER-xxxxxx) তৈরি করুন', 'Create Permanent Registered Account from Guest')}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="password"
                      minLength={8}
                      maxLength={128}
                      value={promoteTempPass}
                      onChange={(e) => setPromoteTempPass(e.target.value)}
                      placeholder={t('অস্থায়ী পাসওয়ার্ড (খালি রাখলে অটো তৈরি হবে)', 'Temp password (optional auto-generate)')}
                      className="min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={promoteReason}
                      onChange={(e) => setPromoteReason(e.target.value)}
                      placeholder={t('অ্যাকাউন্ট তৈরির কারণ...', 'Reason for account creation...')}
                      className="min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" size="sm" variant="primary" className="min-h-[44px]" disabled={busy === 'promote_guest'}>
                      {t('নিবন্ধিত অ্যাকাউন্ট তৈরি করুন', 'Create Registered Account')}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="min-h-[44px]" onClick={() => setShowPromoteForm(false)}>
                      {t('বাতিল', 'Cancel')}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* OTP-Verified Identity Form */}
            {canEditIdentity && (
              <form
                onSubmit={handleSaveIdentity}
                className="space-y-3 rounded-xl border border-border bg-bg/50 p-4"
              >
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold text-ink">
                    {t(
                      'নিবন্ধিত নাম, ইমেইল ও প্রাইমারি ফোন পরিবর্তন',
                      'Edit Registered Name, Email & Primary Phone',
                    )}
                  </h3>
                  <p className="text-[11px] text-muted">
                    {t(
                      'স্থায়ী Customer ID অপরিবর্তিত থাকে এবং সব পূর্বের অর্ডার ও ইনভয়েস সংরক্ষিত থাকে। ফোন পরিবর্তনে ওটিপি বাধ্যতামূলক ও ডুপ্লিকেট নম্বর ব্লক করা হয়।',
                      'Permanent Customer ID and all past orders/invoices remain intact. Changing primary phone requires OTP verification and blocks duplicate phone conflicts.',
                    )}
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-muted">
                    {t('পূর্ণ নাম', 'Full Name')}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-muted">
                    {t('ইমেইল (ঐচ্ছিক)', 'Email (Optional)')}
                  </label>
                  <input
                    type="email"
                    maxLength={254}
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-muted">
                    {t('প্রাইমারি মোবাইল নম্বর', 'Primary Phone Number')}
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="tel"
                      required
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="min-w-0 flex-1 min-h-[44px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                    />
                    {phoneChanged && !(canOverrideOtp && skipOtpOverride) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-[44px] whitespace-nowrap shrink-0"
                        disabled={busy === 'phone_otp'}
                        onClick={() => void handleRequestPhoneOtp()}
                      >
                        {t('ওটিপি পাঠান', 'Send OTP')}
                      </Button>
                    )}
                  </div>
                </div>

                {phoneChanged && canOverrideOtp && (
                  <label className="inline-flex items-start gap-2 text-[11px] text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipOtpOverride}
                      onChange={(e) => setSkipOtpOverride(e.target.checked)}
                      className="mt-0.5 size-4 accent-emerald-700"
                    />
                    <span>
                      {t(
                        'অ্যাডমিন ওভাররাইড: ওটিপি ছাড়াই ফোন নম্বর পরিবর্তন করুন (অডিট লগে সংরক্ষিত হবে)',
                        'Admin Override: update phone without OTP (recorded in immutable audit log)',
                      )}
                    </span>
                  </label>
                )}

                {phoneChanged && !(canOverrideOtp && skipOtpOverride) && (
                  <div className="space-y-1 rounded-lg border border-amber-300/60 bg-amber-50/70 p-3 dark:border-amber-900 dark:bg-amber-950/20">
                    <label className="block text-[11px] font-semibold text-ink">
                      {t('৬ সংখ্যার ফোন যাচাই ওটিপি', '6-Digit Phone Verification OTP')}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={phoneOtpCode}
                      onChange={(e) => setPhoneOtpCode(e.target.value)}
                      placeholder={t('৬ সংখ্যার কোড লিখুন', 'Enter 6-digit OTP')}
                      className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                    />
                    {otpSentForPhone && (
                      <p className="text-[11px] text-muted">
                        {t(`ওটিপি পাঠানো হয়েছে: ${otpSentForPhone}`, `OTP sent for: ${otpSentForPhone}`)}
                        {sandboxOtpPreview ? ` · Sandbox OTP: ${sandboxOtpPreview}` : ''}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-muted">
                    {t('পরিবর্তনের কারণ (অডিট লগ বাধ্যতামূলক)', 'Audit Reason (Required)')}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={400}
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder={t('যেমন: গ্রাহকের যাচাইকৃত সাপোর্ট অনুরোধে নম্বর হালনাগাদ', 'e.g. Verified customer support phone update request')}
                    className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                  />
                </div>

                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  className="min-h-[44px]"
                  disabled={busy === 'save_identity'}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  {t('তথ্য সেভ ও অডিট লগ করুন', 'Save & Audit Log')}
                </Button>
              </form>
            )}

            {/* Security Governance: Password Reset, Account Status, Disable 2FA */}
            <div className="space-y-4">
              {canEditIdentity && (
                <form
                  onSubmit={handleResetPassword}
                  className="space-y-2.5 rounded-xl border border-border bg-bg/50 p-4"
                >
                  <div className="flex items-center gap-1.5">
                    <KeyRound className="size-3.5 text-ink" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-ink">
                      {t('গ্রাহকের পাসওয়ার্ড রিসেট', 'Reset Customer Password')}
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={tempPassword}
                      onChange={(e) => setTempPassword(e.target.value)}
                      placeholder={t('অস্থায়ী পাসওয়ার্ড (৮+ অক্ষর)', 'Temp password (8+ chars)')}
                      className="min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={resetReason}
                      onChange={(e) => setResetReason(e.target.value)}
                      placeholder={t('কারণ লিখুন', 'Reason for reset')}
                      className="min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="min-h-[44px]"
                    disabled={busy === 'reset_pwd'}
                  >
                    <Lock className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                    {t('অস্থায়ী পাসওয়ার্ড সেট করুন', 'Set Temporary Password')}
                  </Button>
                </form>
              )}

              {canManageStatus && (
                <form
                  onSubmit={handleUpdateStatus}
                  className="space-y-2.5 rounded-xl border border-border bg-bg/50 p-4"
                >
                  <div className="flex items-center gap-1.5">
                    <ShieldAlert className="size-3.5 text-ink" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-ink">
                      {t('অ্যাকাউন্ট স্ট্যাটাস নিয়ন্ত্রণ', 'Account Status Control')}
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={nextStatus}
                      onChange={(e) =>
                        setNextStatus(e.target.value as 'active' | 'suspended' | 'blocked')
                      }
                      className="min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    >
                      <option value="active">{t('সক্রিয় (Active)', 'Active')}</option>
                      <option value="suspended">{t('সাময়িক স্থগিত (Suspended)', 'Suspended')}</option>
                      <option value="blocked">{t('ব্লকড (Blocked)', 'Blocked')}</option>
                    </select>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                      placeholder={t('স্ট্যাটাস পরিবর্তনের কারণ', 'Reason for status change')}
                      className="min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="min-h-[44px]"
                    disabled={busy === 'set_status'}
                  >
                    {t('স্ট্যাটাস আপডেট করুন', 'Update Account Status')}
                  </Button>
                </form>
              )}

              {canManageStatus && account.totpEnabled && (
                <form
                  onSubmit={handleDisable2fa}
                  className="space-y-2.5 rounded-xl border border-amber-300/70 bg-amber-50/60 p-4 dark:border-amber-900 dark:bg-amber-950/20"
                >
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="size-3.5 text-ink" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-ink">
                      {t('গ্রাহকের 2FA নিষ্ক্রিয় করুন', 'Disable Customer 2FA')}
                    </h3>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={disable2faReason}
                      onChange={(e) => setDisable2faReason(e.target.value)}
                      placeholder={t('2FA বন্ধ করার যাচাইকৃত কারণ', 'Verified reason for disabling 2FA')}
                      className="min-w-0 flex-1 min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="danger"
                      className="min-h-[44px] shrink-0"
                      disabled={busy === 'disable_2fa'}
                    >
                      {t('2FA বন্ধ করুন', 'Disable 2FA')}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 2. Saved Multi-Address Book under Permanent Customer ID or Guest Phone */}
      {(account || resolvedGuestPhone) && (() => {
        const activeSavedAddresses = account
          ? account.savedAddresses
          : (guestProfile?.savedAddresses ?? []);
        const addrTargetPayload = account
          ? { customerId: account.customerId, customerPublicId: account.customerPublicId }
          : { guestPhone: resolvedGuestPhone };
        const holderName = account?.fullName || guestProfile?.fullName || guestInitialName || '';
        const holderPhone = account?.phone || resolvedGuestPhone;
        const upazilasForDistrict = getUpazilasByDistrict(addrDistrictId);
        const startNewAddr = () => {
          const isFirst = activeSavedAddresses.length === 0;
          const fallbackDistrictId = 47;
          const firstUpazila = getUpazilasByDistrict(fallbackDistrictId)[0]?.id ?? 365;
          setEditingAddrId('new');
          setAddrType(isFirst ? 'home' : 'other');
          setAddrLabel(isFirst ? t('মূল ঠিকানা', 'Default Address') : '');
          setAddrRecipientName('');
          setAddrDeliveryPhone('');
          setAddrDistrictId(fallbackDistrictId);
          setAddrUpazilaId(firstUpazila);
          setAddrPostCode('');
          setAddrStreet('');
          setAddrLandmark('');
          setAddrIsDefault(isFirst);
          setAddrReason('');
        };
        const startEditAddr = (addr: CustomerSavedAddress) => {
          setEditingAddrId(addr.id);
          setAddrType(addr.addressType ?? 'home');
          setAddrLabel(addr.label ?? '');
          setAddrRecipientName(addr.isDefault ? '' : addr.recipientName ?? '');
          setAddrDeliveryPhone(addr.isDefault ? '' : addr.deliveryPhone ?? '');
          setAddrDistrictId(addr.districtId);
          setAddrUpazilaId(addr.upazilaId);
          setAddrPostCode(addr.postCode ?? '');
          setAddrStreet(addr.streetAddress ?? '');
          setAddrLandmark(addr.landmark ?? '');
          setAddrIsDefault(Boolean(addr.isDefault));
          setAddrReason('');
        };
        const handleSaveAddress = async (e: React.FormEvent) => {
          e.preventDefault();
          const res = await postWorkspace('save_addr', {
            operation: 'admin_upsert_customer_address',
            ...addrTargetPayload,
            address: {
              ...(editingAddrId && editingAddrId !== 'new' ? { id: editingAddrId } : {}),
              addressType: addrType,
              label: addrLabel.trim() || (addrIsDefault ? 'মূল ঠিকানা' : 'অতিরিক্ত ঠিকানা'),
              ...(!addrIsDefault && addrRecipientName.trim()
                ? { recipientName: addrRecipientName.trim() }
                : {}),
              ...(!addrIsDefault && addrDeliveryPhone.trim()
                ? { deliveryPhone: addrDeliveryPhone.trim() }
                : {}),
              districtId: addrDistrictId,
              upazilaId: addrUpazilaId,
              ...(addrPostCode.trim() ? { postCode: addrPostCode.trim() } : {}),
              streetAddress: addrStreet.trim(),
              landmark: addrLandmark.trim(),
              isDefault: addrIsDefault,
            },
            reasonBn: addrReason.trim(),
          });
          if (!res.ok) {
            setNotice({
              tone: 'error',
              text:
                String(res.data.errorBn || '') ||
                t('ঠিকানা সংরক্ষণ করা যায়নি।', 'Could not save customer address.'),
            });
            return;
          }
          setEditingAddrId(null);
          setAddrReason('');
          setNotice({
            tone: 'success',
            text: t(
              'গ্রাহকের ঠিকানা বই আপডেট হয়েছে (পূর্বের অর্ডার স্লিপ অপরিবর্তিত)।',
              'Customer address book updated (historical order snapshots preserved).',
            ),
          });
          await onRefreshWorkspace?.();
        };
        const handleMakeDefaultAddr = async (addr: CustomerSavedAddress) => {
          const res = await postWorkspace(`def_addr:${addr.id}`, {
            operation: 'admin_upsert_customer_address',
            ...addrTargetPayload,
            address: {
              id: addr.id,
              addressType: addr.addressType ?? 'home',
              label: addr.label || 'মূল ঠিকানা',
              districtId: addr.districtId,
              upazilaId: addr.upazilaId,
              postCode: addr.postCode,
              streetAddress: addr.streetAddress,
              landmark: addr.landmark,
              isDefault: true,
            },
            reasonBn: t('অ্যাডমিন প্যানেল থেকে ডিফল্ট ঠিকানা পরিবর্তন', 'Admin set default address'),
          });
          if (!res.ok) {
            setNotice({
              tone: 'error',
              text: String(res.data.errorBn || '') || t('ডিফল্ট পরিবর্তন ব্যর্থ হয়েছে।', 'Failed to set default.'),
            });
            return;
          }
          setNotice({
            tone: 'success',
            text: t('ডিফল্ট ঠিকানা আপডেট হয়েছে।', 'Default address updated.'),
          });
          await onRefreshWorkspace?.();
        };
        const handleDeleteAddr = async (addr: CustomerSavedAddress) => {
          const res = await postWorkspace(`del_addr:${addr.id}`, {
            operation: 'admin_delete_customer_address',
            ...addrTargetPayload,
            addressId: addr.id,
            reasonBn: t(`অ্যাডমিন কর্তৃক ঠিকানা "${addr.label}" অপসারণ`, `Admin removed address "${addr.label}"`),
          });
          if (!res.ok) {
            setNotice({
              tone: 'error',
              text: String(res.data.errorBn || '') || t('ঠিকানা মুছে ফেলা যায়নি।', 'Failed to remove address.'),
            });
            return;
          }
          if (editingAddrId === addr.id) setEditingAddrId(null);
          setNotice({
            tone: 'success',
            text: t('ঠিকানা মুছে ফেলা হয়েছে।', 'Address removed.'),
          });
          await onRefreshWorkspace?.();
        };

        return (
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="size-4 text-ink" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-ink">
                  {t('সংরক্ষিত ঠিকানা বই (ডিফল্ট ও অতিরিক্ত ঠিকানা)', 'Saved Multi-Address Book (Default & Extra)')}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted tabular-nums">
                  {formatLocaleNumber(activeSavedAddresses.length, locale)} {t('টি', 'saved')}
                </span>
                {canEditIdentity && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-[36px]"
                    onClick={editingAddrId === 'new' ? () => setEditingAddrId(null) : startNewAddr}
                  >
                    {editingAddrId === 'new' ? (
                      <>
                        <X className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                        {t('বন্ধ করুন', 'Close')}
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                        {t('নতুন ঠিকানা যোগ করুন', 'Add Address')}
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>

            {editingAddrId && canEditIdentity && (
              <form
                onSubmit={handleSaveAddress}
                className="rounded-xl border border-emerald-300/80 bg-emerald-50/40 dark:border-emerald-800 dark:bg-emerald-950/20 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    {editingAddrId === 'new'
                      ? t('নতুন ঠিকানা যোগ করুন', 'Add Customer Address')
                      : t('ঠিকানা সম্পাদনা করুন', 'Edit Customer Address')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setEditingAddrId(null)}
                    className="text-xs text-muted hover:text-ink"
                  >
                    {t('বাতিল', 'Cancel')}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('ধরন', 'Type')}
                    </label>
                    <select
                      value={addrType}
                      onChange={(e) => setAddrType(e.target.value as CustomerAddressType)}
                      className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    >
                      <option value="home">{t('বাসা', 'Home')}</option>
                      <option value="office">{t('অফিস', 'Office')}</option>
                      <option value="business">{t('ব্যবসা', 'Business')}</option>
                      <option value="other">{t('অন্যান্য', 'Other')}</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('লেবেল', 'Label')}
                    </label>
                    <input
                      type="text"
                      required
                      value={addrLabel}
                      onChange={(e) => setAddrLabel(e.target.value)}
                      placeholder={t('যেমন: মূল ঠিকানা / মায়ের বাসা', 'e.g. Home / Mom House')}
                      className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addrIsDefault}
                    onChange={(e) => setAddrIsDefault(e.target.checked)}
                    className="size-4 accent-emerald-700"
                  />
                  <span>
                    {t(
                      'এটি ডিফল্ট ঠিকানা (মূল অ্যাকাউন্টের নাম ও ফোন স্বয়ংক্রিয়ভাবে ব্যবহৃত হবে)',
                      'Set as Default Address (uses main account holder name & phone)',
                    )}
                  </span>
                </label>

                {!addrIsDefault && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-muted mb-1">
                        {t('বিকল্প প্রাপকের নাম (ঐচ্ছিক)', 'Extra Recipient Name (Optional)')}
                      </label>
                      <input
                        type="text"
                        value={addrRecipientName}
                        onChange={(e) => setAddrRecipientName(e.target.value)}
                        placeholder={holderName}
                        className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-muted mb-1">
                        {t('বিকল্প প্রাপকের ফোন (ঐচ্ছিক)', 'Extra Delivery Phone (Optional)')}
                      </label>
                      <input
                        type="tel"
                        value={addrDeliveryPhone}
                        onChange={(e) => setAddrDeliveryPhone(e.target.value)}
                        placeholder={holderPhone}
                        className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('জেলা', 'District')}
                    </label>
                    <select
                      value={addrDistrictId}
                      onChange={(e) => {
                        const nextD = Number(e.target.value);
                        setAddrDistrictId(nextD);
                        const firstU = getUpazilasByDistrict(nextD)[0]?.id;
                        if (firstU) setAddrUpazilaId(firstU);
                      }}
                      className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    >
                      {BD_DISTRICTS.map((d) => (
                        <option key={d.id} value={d.id}>
                          {bn ? d.name_bn : d.name_en}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('উপজেলা / থানা', 'Upazila / Thana')}
                    </label>
                    <select
                      value={addrUpazilaId}
                      onChange={(e) => setAddrUpazilaId(Number(e.target.value))}
                      className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    >
                      {upazilasForDistrict.map((u) => (
                        <option key={u.id} value={u.id}>
                          {bn ? u.name_bn : u.name_en}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('পোস্ট কোড', 'Post Code')}
                    </label>
                    <input
                      type="text"
                      value={addrPostCode}
                      onChange={(e) => setAddrPostCode(e.target.value)}
                      placeholder="1205"
                      className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('বিস্তারিত রাস্তার ঠিকানা', 'Street Address')}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={addrStreet}
                      onChange={(e) => setAddrStreet(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">
                      {t('ল্যান্ডমার্ক', 'Landmark')}
                    </label>
                    <input
                      type="text"
                      value={addrLandmark}
                      onChange={(e) => setAddrLandmark(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={addrReason}
                    onChange={(e) => setAddrReason(e.target.value)}
                    placeholder={t('পরিবর্তনের কারণ (অডিট লগের জন্য)...', 'Audit reason for edit...')}
                    className="min-w-0 flex-1 min-h-[42px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    className="min-h-[42px] shrink-0"
                    disabled={busy === 'save_addr'}
                  >
                    {t('ঠিকানা সেভ করুন', 'Save Address')}
                  </Button>
                </div>
              </form>
            )}

            {activeSavedAddresses.length === 0 ? (
              <p className="text-xs text-muted">
                {t('গ্রাহক এখনো অ্যাকাউন্ট অ্যাড্রেস বুকে কোনো ঠিকানা সংরক্ষণ করেননি।', 'No saved addresses in account address book yet.')}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeSavedAddresses.map((addr) => {
                  const labelMeta = ADDRESS_TYPE_LABELS[addr.addressType ?? 'home'] ?? ADDRESS_TYPE_LABELS.other;
                  const upazila = getUpazilaById(addr.upazilaId);
                  const district = getDistrictById(addr.districtId);
                  const upazilaLabel = (bn ? upazila?.name_bn : upazila?.name_en) || addr.recipientZone;
                  const districtLabel = (bn ? district?.name_bn : district?.name_en) || addr.recipientCity;
                  const displayRecipient = addr.isDefault
                    ? `${holderName} · ${holderPhone}`
                    : [addr.recipientName || holderName, addr.deliveryPhone || holderPhone]
                        .filter(Boolean)
                        .join(' · ');
                  return (
                    <div
                      key={addr.id}
                      className="rounded-xl border border-border bg-bg/50 p-3.5 text-xs space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink">
                            {bn ? labelMeta.bn : labelMeta.en}
                          </span>
                          {addr.label && <span className="font-semibold text-ink">{addr.label}</span>}
                          {addr.isDefault ? (
                            <span className="rounded-md bg-emerald-700/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                              {t('ডিফল্ট ঠিকানা', 'Default')}
                            </span>
                          ) : (
                            <span className="rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">
                              {t('অতিরিক্ত ঠিকানা', 'Extra')}
                            </span>
                          )}
                        </div>
                        {canEditIdentity && (
                          <div className="flex items-center gap-1 shrink-0">
                            {!addr.isDefault && (
                              <button
                                type="button"
                                disabled={Boolean(busy)}
                                onClick={() => void handleMakeDefaultAddr(addr)}
                                className="rounded-md border border-border bg-surface px-2 py-1 text-[10px] font-medium text-ink hover:bg-bg"
                              >
                                {t('ডিফল্ট করুন', 'Make Default')}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => startEditAddr(addr)}
                              aria-label={t('সম্পাদনা', 'Edit')}
                              className="rounded-md border border-border bg-surface p-1.5 text-ink hover:bg-bg"
                            >
                              <Pencil className="size-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void handleDeleteAddr(addr)}
                              aria-label={t('মুছুন', 'Delete')}
                              className="rounded-md border border-rose-200 bg-surface p-1.5 text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="size-3" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                      <p className="text-ink font-medium">{addr.streetAddress}</p>
                      {addr.landmark && (
                        <p className="text-muted">
                          {t('ল্যান্ডমার্ক', 'Landmark')}: {addr.landmark}
                        </p>
                      )}
                      <p className="text-muted">
                        {addr.isDefault
                          ? t('মূল অ্যাকাউন্ট প্রাপক', 'Account Recipient')
                          : t('ডেলিভারি প্রাপক', 'Delivery Recipient')}
                        : {displayRecipient}
                      </p>
                      <p className="text-muted">
                        {[upazilaLabel, districtLabel, addr.postCode].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* 3. Return Window Policy, Per-Order Override & Refund/Courier-Deduction Settlement */}
      {(canOverrideReturn || canSettleRefund || canManageStatus) && (
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <RotateCcw className="size-4 text-ink" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">
                {t(
                  'রিটার্ন সময়সীমা ওভাররাইড ও রিফান্ড/কুরিয়ার কর্তন সমন্বয়',
                  'Return Window Override & Refund / Courier Deduction Settlement',
                )}
              </h2>
            </div>
            {canManageStatus && (
              <form onSubmit={handleSaveReturnWindow} className="flex items-center gap-2">
                <label className="text-[11px] text-muted whitespace-nowrap">
                  {t('গ্লোবাল উইন্ডো (ঘণ্টা):', 'Global window (hrs):')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={windowHoursInput}
                  onChange={(e) => setWindowHoursInput(e.target.value)}
                  className="w-20 min-h-[40px] rounded-lg border border-border bg-bg px-2.5 font-mono text-base sm:text-xs text-ink"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  className="min-h-[40px]"
                  disabled={busy === 'return_window'}
                >
                  {t('সেভ', 'Save')}
                </Button>
              </form>
            )}
          </div>

          {orders.length === 0 ? (
            <p className="text-xs text-muted">
              {t('এই গ্রাহকের কোনো অর্ডার পাওয়া যায়নি।', 'No orders available for this customer.')}
            </p>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-muted">
                  {t('অর্ডার নির্বাচন করুন', 'Select Order')}
                </label>
                <select
                  value={selectedOrderNo}
                  onChange={(e) => setSelectedOrderNo(e.target.value)}
                  className="w-full max-w-md min-h-[44px] rounded-lg border border-border bg-bg px-3 font-mono text-base sm:text-xs text-ink"
                >
                  {orders.map((ord) => (
                    <option key={ord.orderNo || ord.id} value={ord.orderNo || ''}>
                      {ord.orderNo} · {ord.status} · {formatPoishaToBdt(ord.totalPayablePoisha ?? 0, locale)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {canOverrideReturn && (
                  <form
                    onSubmit={handleReturnOverride}
                    className="space-y-2.5 rounded-xl border border-border bg-bg/50 p-4"
                  >
                    <h3 className="text-xs font-semibold text-ink">
                      {t('২৪ ঘণ্টা রিটার্ন সময়সীমা ওভাররাইড', 'Override 24h Return Window')}
                    </h3>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder={t('বিশেষ অনুমোদনের কারণ লিখুন...', 'Reason for special return approval...')}
                      className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      className="min-h-[44px]"
                      disabled={busy === 'return_override' || !selectedOrderNo}
                    >
                      {t('রিটার্ন ওভাররাইড অনুমোদন করুন', 'Approve Return Override')}
                    </Button>
                  </form>
                )}

                {canSettleRefund && (
                  <form
                    onSubmit={handleSettleRefund}
                    className="space-y-2.5 rounded-xl border border-border bg-bg/50 p-4"
                  >
                    <h3 className="text-xs font-semibold text-ink">
                      {t('রিটার্ন রিফান্ড ও কুরিয়ার কর্তন সমন্বয়', 'Settle Return Refund & Courier Deduction')}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        required
                        value={refundTaka}
                        onChange={(e) => setRefundTaka(e.target.value)}
                        placeholder={t('রিফান্ড (টাকা)', 'Refund (BDT)')}
                        className="min-h-[44px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        required
                        value={courierDeductionTaka}
                        onChange={(e) => setCourierDeductionTaka(e.target.value)}
                        placeholder={t('কুরিয়ার কর্তন (টাকা)', 'Courier deduction (BDT)')}
                        className="min-h-[44px] rounded-lg border border-border bg-surface px-3 font-mono text-base sm:text-xs text-ink"
                      />
                    </div>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder={t('রিফান্ড ও কর্তনের বিবরণ/কারণ', 'Refund & courier deduction note')}
                      className="w-full min-h-[44px] rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-ink"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="primary"
                      className="min-h-[44px]"
                      disabled={busy === 'settle_refund' || !selectedOrderNo}
                    >
                      {t('রিফান্ড ও ইনভয়েস সমন্বয় সেভ করুন', 'Settle Refund & Update Invoice Summary')}
                    </Button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. Verified Customer Product Reviews Moderation */}
      {account && canModerateReviews && (
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Star className="size-4 text-ink" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">
                {t('যাচাইকৃত পণ্য রিভিউ মডারেশন', 'Verified Product Reviews Moderation')}
              </h2>
            </div>
            <span className="text-xs text-muted tabular-nums">
              {formatLocaleNumber(account.reviews.length, locale)} {t('টি রিভিউ', 'reviews')}
            </span>
          </div>

          {account.reviews.length === 0 ? (
            <p className="text-xs text-muted">
              {t('এই গ্রাহক এখনো কোনো রিভিউ জমা দেননি।', 'This customer has not submitted any product reviews yet.')}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {account.reviews.map((rev) => {
                const status = rev.moderationStatus ?? 'approved';
                return (
                  <li
                    key={rev.id}
                    className="py-3.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-ink">
                          {rev.purchaseOrderNo || rev.productId}
                        </span>
                        <span className="font-semibold text-amber-700 dark:text-amber-300">
                          {rev.rating}/5
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                            status === 'approved'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : status === 'hidden'
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : 'border-amber-300 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {status.toUpperCase()}
                        </span>
                        <span className="text-muted tabular-nums">
                          {formatLocaleDateTime(rev.createdAt, locale)}
                        </span>
                      </div>
                      <p className="text-ink break-words">{rev.comment}</p>
                      {rev.evidenceImageUrls && rev.evidenceImageUrls.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {rev.evidenceImageUrls.map((url, idx) => (
                            <a
                              key={url}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] underline text-emerald-800 dark:text-emerald-300"
                            >
                              {t(`প্রমাণ ছবি #${idx + 1}`, `Evidence #${idx + 1}`)}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {status !== 'approved' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-[40px]"
                          disabled={busy === `rev:${rev.id}`}
                          onClick={() => void handleModerateReview(rev.id, 'approved')}
                        >
                          <Eye className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                          {t('অনুমোদন', 'Approve')}
                        </Button>
                      )}
                      {status !== 'hidden' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-[40px]"
                          disabled={busy === `rev:${rev.id}`}
                          onClick={() => void handleModerateReview(rev.id, 'hidden')}
                        >
                          <EyeOff className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                          {t('হাইড', 'Hide')}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
