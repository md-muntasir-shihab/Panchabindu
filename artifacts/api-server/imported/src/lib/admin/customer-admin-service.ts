// Server-side Admin Customer Identity, OTP-Verified Edits, Return Override,
// Refund/Courier-Deduction Settlement, Return Window Policy & Review Moderation.
import {
  adminCreateCustomerFromGuest,
  adminDisableCustomerMfa,
  adminResetCustomerPassword,
  adminSetCustomerAccountStatus,
  adminUpdateCustomerIdentity,
  getCustomerPrincipalById,
  listCustomerPrincipals,
  type SanitizedCustomerPrincipalDTO,
} from '../security/crypto-session';
import {
  dispatchCustomerOtp,
  sendCustomerSecurityAlert,
  verifyCustomerOtp,
} from '../identity/customer-otp-service';
import {
  readErpState,
  syncCustomerIdentityInStore,
  writeErpState,
  type ProductReviewRecord,
} from '../db/repository';
import {
  appendImmutableAuditLog,
  readAdminStore,
  writeAdminStore,
} from './phase4a-service';
import crypto from 'node:crypto';
import { getDistrictById, getUpazilaById } from '../geo/bd-geocode';
import { isValidBdPostCode, resolveGeoCourierDefaults } from '../geo/bd-courier-geo';
import { normalizeEmail, normalizePhone } from '../identity/contact';
import type { ActorSecurityContext, SystemRoleSlug } from '../../types/permissions';
import type { CustomerAddressType, CustomerDefaultProfileRecord, CustomerSavedAddress } from '../../types/domain';

export interface AdminGuestCustomerProfileDTO {
  profileKey: string;
  phone: string;
  previousPhones: string[];
  fullName: string;
  email: string | null;
  alternatePhone: string | null;
  savedAddresses: CustomerSavedAddress[];
  updatedAt: string;
}

export interface AdminCustomerAccountSummaryDTO {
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

const CUSTOMER_DOSSIER_VIEW_ROLES: ReadonlySet<SystemRoleSlug> = new Set([
  'super_admin',
  'admin',
  'customer_support',
  'order_manager',
  'finance_manager',
]);

const IDENTITY_EDIT_ROLES: ReadonlySet<SystemRoleSlug> = new Set([
  'super_admin',
  'admin',
  'customer_support',
]);

const HIGH_PRIVILEGE_ADMIN_ROLES: ReadonlySet<SystemRoleSlug> = new Set([
  'super_admin',
  'admin',
]);

const RETURN_OVERRIDE_ROLES: ReadonlySet<SystemRoleSlug> = new Set([
  'super_admin',
  'admin',
  'customer_support',
  'order_manager',
]);

const REFUND_SETTLEMENT_ROLES: ReadonlySet<SystemRoleSlug> = new Set([
  'super_admin',
  'admin',
  'finance_manager',
]);

const REVIEW_MODERATION_ROLES: ReadonlySet<SystemRoleSlug> = new Set([
  'super_admin',
  'admin',
  'customer_support',
  'marketing_manager',
]);

export function listAdminCustomerAccounts(
  ctx: ActorSecurityContext | null,
): AdminCustomerAccountSummaryDTO[] {
  if (!ctx || !CUSTOMER_DOSSIER_VIEW_ROLES.has(ctx.roleSlug)) return [];
  const principals = listCustomerPrincipals();
  const erpState = readErpState();
  const reviews = erpState.reviews ?? [];
  return principals.map((p) => {
    const profile = erpState.customerProfiles?.[p.customerId];
    const rawSaved = [...(profile?.savedAddresses ?? [])];
    if (profile?.streetAddress && !rawSaved.some((a) => a.isDefault)) {
      rawSaved.unshift({
        id: 'addr-default',
        addressType: 'home',
        label: 'মূল ঠিকানা',
        divisionId: profile.divisionId,
        districtId: profile.districtId,
        upazilaId: profile.upazilaId,
        postCode: profile.postCode,
        postOffice: profile.postOffice,
        recipientCity: profile.recipientCity,
        recipientZone: profile.recipientZone,
        recipientArea: profile.recipientArea,
        streetAddress: profile.streetAddress,
        landmark: profile.landmark,
        isDefault: true,
        createdAt: profile.updatedAt || p.createdAt,
        updatedAt: profile.updatedAt || p.updatedAt,
      });
    }
    rawSaved.sort((a, b) => (a.isDefault === b.isDefault ? 0 : a.isDefault ? -1 : 1));
    const customerReviews = reviews.filter(
      (r) =>
        r.customerId === p.customerId ||
        (p.customerPublicId && r.customerPublicId === p.customerPublicId),
    );
    return {
      customerId: p.customerId,
      customerPublicId: p.customerPublicId,
      fullName: p.fullName,
      phone: p.phone,
      email: p.email,
      accountStatus: p.accountStatus,
      mustChangePassword: p.mustChangePassword,
      totpEnabled: p.totpEnabled,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      lastPhoneChangedAt: p.lastPhoneChangedAt,
      savedAddresses: rawSaved,
      reviews: customerReviews,
    };
  });
}

const GUEST_PROFILE_PREFIX = 'guest:';

function guestProfileKeyForPhone(cleanPhone: string): string {
  return `${GUEST_PROFILE_PREFIX}${cleanPhone}`;
}

function normalizeSavedAddressList(
  profile: CustomerDefaultProfileRecord | undefined,
  fallbackCreatedAt: string,
): CustomerSavedAddress[] {
  const rawSaved = [...(profile?.savedAddresses ?? [])];
  if (profile?.streetAddress && !rawSaved.some((a) => a.isDefault)) {
    rawSaved.unshift({
      id: 'addr-default',
      addressType: 'home',
      label: 'মূল ঠিকানা',
      divisionId: profile.divisionId,
      districtId: profile.districtId,
      upazilaId: profile.upazilaId,
      postCode: profile.postCode,
      postOffice: profile.postOffice,
      recipientCity: profile.recipientCity,
      recipientZone: profile.recipientZone,
      recipientArea: profile.recipientArea,
      streetAddress: profile.streetAddress,
      landmark: profile.landmark,
      isDefault: true,
      createdAt: profile.updatedAt || fallbackCreatedAt,
      updatedAt: profile.updatedAt || fallbackCreatedAt,
    });
  }
  rawSaved.sort((a, b) => (a.isDefault === b.isDefault ? 0 : a.isDefault ? -1 : 1));
  return rawSaved;
}

export function listAdminGuestCustomerProfiles(
  ctx: ActorSecurityContext | null,
): AdminGuestCustomerProfileDTO[] {
  if (!ctx || !CUSTOMER_DOSSIER_VIEW_ROLES.has(ctx.roleSlug)) return [];
  const erpState = readErpState();
  const profiles = erpState.customerProfiles ?? {};
  const registeredIds = new Set(listCustomerPrincipals().map((p) => p.customerId));
  const out: AdminGuestCustomerProfileDTO[] = [];
  for (const [key, profile] of Object.entries(profiles)) {
    if (!key.startsWith(GUEST_PROFILE_PREFIX) && registeredIds.has(key)) continue;
    if (!key.startsWith(GUEST_PROFILE_PREFIX)) continue;
    const cleanPhone = normalizePhone(profile.phone);
    if (!cleanPhone) continue;
    out.push({
      profileKey: key,
      phone: cleanPhone,
      previousPhones: Array.isArray(profile.previousPhones) ? profile.previousPhones : [],
      fullName: profile.fullName ?? '',
      email: profile.email ?? null,
      alternatePhone: profile.alternatePhone ?? null,
      savedAddresses: normalizeSavedAddressList(profile, profile.updatedAt || new Date(0).toISOString()),
      updatedAt: profile.updatedAt || new Date(0).toISOString(),
    });
  }
  return out;
}

function resolveAddressTargetProfile(input: {
  customerId?: string;
  customerPublicId?: string;
  guestPhone?: string;
}): {
  ok: true;
  isGuest: boolean;
  profileKey: string;
  auditTargetId: string;
  displayName: string;
  phone: string;
  email: string | null;
  customerId?: string;
  customerPublicId?: string;
  fallbackCreatedAt: string;
} | {
  ok: false;
  statusCode: number;
  code: string;
  errorBn: string;
} {
  const lookupKey = (input.customerId || input.customerPublicId || '').trim();
  if (lookupKey) {
    const target = getCustomerPrincipalById(lookupKey);
    if (!target) {
      return {
        ok: false,
        statusCode: 404,
        code: 'NOT_FOUND',
        errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।',
      };
    }
    return {
      ok: true,
      isGuest: false,
      profileKey: target.customerId,
      auditTargetId: target.customerPublicId,
      displayName: target.fullName,
      phone: target.phone,
      email: target.email,
      customerId: target.customerId,
      customerPublicId: target.customerPublicId,
      fallbackCreatedAt: target.createdAt,
    };
  }
  const cleanGuestPhone = normalizePhone(input.guestPhone ?? '');
  if (!cleanGuestPhone) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক গ্রাহক অ্যাকাউন্ট বা ১১ সংখ্যার গেস্ট মোবাইল নম্বর দিন।',
    };
  }
  return {
    ok: true,
    isGuest: true,
    profileKey: guestProfileKeyForPhone(cleanGuestPhone),
    auditTargetId: `GUEST-${cleanGuestPhone}`,
    displayName: '',
    phone: cleanGuestPhone,
    email: null,
    fallbackCreatedAt: new Date().toISOString(),
  };
}

export function adminUpsertCustomerAddressWithAudit(
  ctx: ActorSecurityContext,
  input: {
    customerId?: string;
    customerPublicId?: string;
    guestPhone?: string;
    address: {
      id?: string;
      addressType: CustomerAddressType;
      label: string;
      recipientName?: string;
      deliveryPhone?: string;
      divisionId?: number;
      districtId: number;
      upazilaId: number;
      postCode?: string;
      postOffice?: string;
      recipientCity?: string;
      recipientZone?: string;
      recipientArea?: string;
      streetAddress: string;
      landmark?: string;
      isDefault?: boolean;
    };
    reasonBn: string;
  },
): {
  success: boolean;
  statusCode: number;
  code?: string;
  errorBn?: string;
  address?: CustomerSavedAddress;
  savedAddresses?: CustomerSavedAddress[];
} {
  if (!IDENTITY_EDIT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      errorBn: 'গ্রাহকের ঠিকানা বই পরিবর্তন করার অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      code: 'REASON_REQUIRED',
      errorBn: 'ঠিকানা পরিবর্তনের স্পষ্ট কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }
  const resolved = resolveAddressTargetProfile(input);
  if (!resolved.ok) {
    return {
      success: false,
      statusCode: resolved.statusCode,
      code: resolved.code,
      errorBn: resolved.errorBn,
    };
  }

  const addrInput = input.address;
  const district = getDistrictById(addrInput.districtId);
  const upazila = getUpazilaById(addrInput.upazilaId);
  if (!district || !upazila || upazila.district_id !== district.id) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_GEO',
      errorBn: 'সঠিক জেলা এবং উপজেলা/থানা নির্বাচন করুন।',
    };
  }
  const cleanStreet = addrInput.streetAddress.trim();
  if (cleanStreet.length < 6) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_ADDRESS',
      errorBn: 'বিস্তারিত ঠিকানা কমপক্ষে ৬ অক্ষরের হতে হবে।',
    };
  }
  const rawDeliveryPhone = addrInput.deliveryPhone?.trim();
  const normalizedDeliveryPhone = rawDeliveryPhone ? normalizePhone(rawDeliveryPhone) : undefined;
  if (rawDeliveryPhone && !normalizedDeliveryPhone) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক ১১ সংখ্যার ডেলিভারি মোবাইল নম্বর দিন (01XXXXXXXXX)।',
    };
  }

  const geo = resolveGeoCourierDefaults({
    districtId: district.id,
    upazilaId: upazila.id,
    streetAddress: cleanStreet,
    landmark: addrInput.landmark,
    existingPostCode: addrInput.postCode,
  });

  const erpState = readErpState();
  erpState.customerProfiles = erpState.customerProfiles ?? {};
  const existingProfile = erpState.customerProfiles[resolved.profileKey];
  const nowIso = new Date().toISOString();
  const list: CustomerSavedAddress[] = normalizeSavedAddressList(
    existingProfile,
    resolved.fallbackCreatedAt,
  );

  const existingIdx = addrInput.id ? list.findIndex((a) => a.id === addrInput.id) : -1;
  const shouldBeDefault =
    addrInput.isDefault === true ||
    (existingIdx >= 0 && list[existingIdx].isDefault && addrInput.isDefault !== false) ||
    list.length === 0;

  if (shouldBeDefault) {
    for (const item of list) {
      item.isDefault = false;
    }
  }

  const nextPostCode = isValidBdPostCode(addrInput.postCode) ? addrInput.postCode!.trim() : geo.postCode;
  const nextPostOffice = addrInput.postOffice?.trim() || undefined;
  const nextCity = addrInput.recipientCity?.trim() || geo.recipientCity;
  const nextZone = addrInput.recipientZone?.trim() || geo.recipientZone;
  const nextArea = addrInput.recipientArea?.trim() || geo.recipientArea;
  const nextLandmark = (addrInput.landmark ?? '').trim();

  const record: CustomerSavedAddress = {
    id: existingIdx >= 0 ? list[existingIdx].id : shouldBeDefault ? 'addr-default' : `addr-${crypto.randomUUID()}`,
    addressType: addrInput.addressType,
    label: addrInput.label.trim().slice(0, 80) || (shouldBeDefault ? 'মূল ঠিকানা' : 'অতিরিক্ত ঠিকানা'),
    recipientName: shouldBeDefault ? undefined : addrInput.recipientName?.trim() || undefined,
    deliveryPhone: shouldBeDefault ? undefined : normalizedDeliveryPhone || undefined,
    divisionId: addrInput.divisionId ?? district.division_id,
    districtId: district.id,
    upazilaId: upazila.id,
    postCode: nextPostCode,
    postOffice: nextPostOffice,
    recipientCity: nextCity,
    recipientZone: nextZone,
    recipientArea: nextArea,
    streetAddress: cleanStreet,
    landmark: nextLandmark,
    isDefault: shouldBeDefault,
    createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : nowIso,
    updatedAt: nowIso,
  };

  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    if (list.length >= 20) {
      return {
        success: false,
        statusCode: 400,
        code: 'LIMIT_REACHED',
        errorBn: 'সর্বোচ্চ ২০টি ঠিকানা সংরক্ষণ করা যাবে।',
      };
    }
    if (shouldBeDefault) {
      list.unshift(record);
    } else {
      list.push(record);
    }
  }

  list.sort((a, b) => (a.isDefault === b.isDefault ? 0 : a.isDefault ? -1 : 1));
  const defaultEntry = list.find((a) => a.isDefault) ?? list[0];
  erpState.customerProfiles[resolved.profileKey] = {
    ...existingProfile,
    customerId: resolved.customerId ?? resolved.profileKey,
    customerPublicId: resolved.customerPublicId,
    fullName: resolved.isGuest ? existingProfile?.fullName ?? '' : resolved.displayName,
    phone: resolved.phone,
    email: resolved.isGuest ? existingProfile?.email ?? null : resolved.email,
    divisionId: defaultEntry.divisionId,
    districtId: defaultEntry.districtId,
    upazilaId: defaultEntry.upazilaId,
    postCode: defaultEntry.postCode || nextPostCode,
    postOffice: defaultEntry.postOffice,
    recipientCity: defaultEntry.recipientCity || nextCity,
    recipientZone: defaultEntry.recipientZone || nextZone,
    recipientArea: defaultEntry.recipientArea || nextArea,
    streetAddress: defaultEntry.streetAddress,
    landmark: defaultEntry.landmark ?? '',
    savedAddresses: list,
    previousPhones: existingProfile?.previousPhones,
    updatedAt: nowIso,
  };
  writeErpState(erpState);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_CUSTOMER_ADDRESS_UPSERTED',
    targetType: 'customer',
    targetId: resolved.auditTargetId,
    summaryBn: `${resolved.isGuest ? 'গেস্ট গ্রাহক' : 'গ্রাহক'} ${resolved.auditTargetId}-এর ${record.isDefault ? 'ডিফল্ট' : 'অতিরিক্ত'} ঠিকানা "${record.label}" ${existingIdx >= 0 ? 'আপডেট' : 'যুক্ত'} করা হয়েছে (পূর্বের অর্ডার অপরিবর্তিত)। কারণ: ${cleanReason}`,
    metadata: {
      isGuest: resolved.isGuest,
      customerId: resolved.customerId ?? null,
      customerPublicId: resolved.customerPublicId ?? null,
      guestPhone: resolved.isGuest ? resolved.phone : null,
      addressId: record.id,
      isDefault: record.isDefault,
      label: record.label,
      districtId: record.districtId,
      upazilaId: record.upazilaId,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    statusCode: 200,
    address: record,
    savedAddresses: list,
  };
}

export function adminDeleteCustomerAddressWithAudit(
  ctx: ActorSecurityContext,
  input: {
    customerId?: string;
    customerPublicId?: string;
    guestPhone?: string;
    addressId: string;
    reasonBn: string;
  },
): {
  success: boolean;
  statusCode: number;
  code?: string;
  errorBn?: string;
  savedAddresses?: CustomerSavedAddress[];
} {
  if (!IDENTITY_EDIT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      errorBn: 'গ্রাহকের ঠিকানা মুছে ফেলার অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      code: 'REASON_REQUIRED',
      errorBn: 'ঠিকানা মুছে ফেলার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }
  const resolved = resolveAddressTargetProfile(input);
  if (!resolved.ok) {
    return {
      success: false,
      statusCode: resolved.statusCode,
      code: resolved.code,
      errorBn: resolved.errorBn,
    };
  }

  const erpState = readErpState();
  const profile = erpState.customerProfiles?.[resolved.profileKey];
  if (!profile) {
    return {
      success: false,
      statusCode: 404,
      code: 'NOT_FOUND',
      errorBn: 'ঠিকানা খুঁজে পাওয়া যায়নি।',
    };
  }

  const currentList = normalizeSavedAddressList(profile, resolved.fallbackCreatedAt);

  const removed = currentList.find((a) => a.id === input.addressId);
  if (!removed) {
    return {
      success: false,
      statusCode: 404,
      code: 'NOT_FOUND',
      errorBn: 'ঠিকানা খুঁজে পাওয়া যায়নি।',
    };
  }
  const nextList = currentList.filter((a) => a.id !== input.addressId);
  const nowIso = new Date().toISOString();

  if (nextList.length > 0 && !nextList.some((a) => a.isDefault)) {
    nextList[0] = {
      ...nextList[0],
      isDefault: true,
      recipientName: undefined,
      deliveryPhone: undefined,
      updatedAt: nowIso,
    };
  }
  nextList.sort((a, b) => (a.isDefault === b.isDefault ? 0 : a.isDefault ? -1 : 1));

  const nextDefault = nextList.find((a) => a.isDefault);
  profile.savedAddresses = nextList;
  if (nextDefault) {
    profile.divisionId = nextDefault.divisionId;
    profile.districtId = nextDefault.districtId;
    profile.upazilaId = nextDefault.upazilaId;
    profile.postCode = nextDefault.postCode || profile.postCode;
    profile.postOffice = nextDefault.postOffice;
    profile.recipientCity = nextDefault.recipientCity || profile.recipientCity;
    profile.recipientZone = nextDefault.recipientZone || profile.recipientZone;
    profile.recipientArea = nextDefault.recipientArea || profile.recipientArea;
    profile.streetAddress = nextDefault.streetAddress;
    profile.landmark = nextDefault.landmark ?? '';
  } else {
    profile.streetAddress = '';
    profile.landmark = '';
  }
  profile.updatedAt = nowIso;
  writeErpState(erpState);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_CUSTOMER_ADDRESS_DELETED',
    targetType: 'customer',
    targetId: resolved.auditTargetId,
    summaryBn: `${resolved.isGuest ? 'গেস্ট গ্রাহক' : 'গ্রাহক'} ${resolved.auditTargetId}-এর ঠিকানা "${removed.label}" মুছে ফেলা হয়েছে। কারণ: ${cleanReason}`,
    metadata: {
      isGuest: resolved.isGuest,
      customerId: resolved.customerId ?? null,
      customerPublicId: resolved.customerPublicId ?? null,
      guestPhone: resolved.isGuest ? resolved.phone : null,
      addressId: removed.id,
      label: removed.label,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    statusCode: 200,
    savedAddresses: nextList,
  };
}

export function adminUpsertGuestCustomerProfileWithAudit(
  ctx: ActorSecurityContext,
  input: {
    currentPhone: string;
    fullName?: string;
    phone?: string;
    email?: string | null;
    alternatePhone?: string | null;
    reasonBn: string;
  },
): {
  success: boolean;
  statusCode: number;
  code?: string;
  errorBn?: string;
  profile?: AdminGuestCustomerProfileDTO;
} {
  if (!IDENTITY_EDIT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      errorBn: 'গেস্ট গ্রাহকের প্রোফাইল পরিবর্তনের অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      code: 'REASON_REQUIRED',
      errorBn: 'পরিবর্তনের স্পষ্ট কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }
  const oldPhone = normalizePhone(input.currentPhone);
  if (!oldPhone) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক ১১ সংখ্যার বর্তমান গেস্ট মোবাইল নম্বর দিন।',
    };
  }
  const nextPhone = input.phone !== undefined ? normalizePhone(input.phone) : oldPhone;
  if (!nextPhone) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক ১১ সংখ্যার নতুন মোবাইল নম্বর দিন।',
    };
  }
  const rawName = input.fullName?.trim().replace(/\s+/g, ' ');
  if (input.fullName !== undefined && (!rawName || rawName.length < 2 || rawName.length > 120)) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_NAME',
      errorBn: 'সঠিক পূর্ণ নাম দিন (কমপক্ষে ২ অক্ষর)।',
    };
  }
  const rawEmail = input.email === undefined ? undefined : (input.email === null ? '' : input.email.trim());
  const cleanEmail = rawEmail === undefined ? undefined : (rawEmail ? normalizeEmail(rawEmail) : null);
  if (rawEmail && !cleanEmail) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_EMAIL',
      errorBn: 'সঠিক ইমেইল ঠিকানা দিন।',
    };
  }
  const rawAlt = input.alternatePhone === undefined ? undefined : (input.alternatePhone === null ? '' : input.alternatePhone.trim());
  const cleanAlt = rawAlt === undefined ? undefined : (rawAlt ? normalizePhone(rawAlt) : null);
  if (rawAlt && !cleanAlt) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'বিকল্প মোবাইল নম্বরটি সঠিক নয় (01XXXXXXXXX)।',
    };
  }

  const erpState = readErpState();
  erpState.customerProfiles = erpState.customerProfiles ?? {};
  const oldKey = guestProfileKeyForPhone(oldPhone);
  const nextKey = guestProfileKeyForPhone(nextPhone);
  const existing = erpState.customerProfiles[oldKey];
  const nowIso = new Date().toISOString();
  const prevPhones = new Set<string>(existing?.previousPhones ?? []);
  if (oldPhone !== nextPhone) {
    prevPhones.add(oldPhone);
  }
  const nextProfile: CustomerDefaultProfileRecord = {
    customerId: nextKey,
    fullName: rawName ?? existing?.fullName ?? '',
    phone: nextPhone,
    email: cleanEmail !== undefined ? cleanEmail : (existing?.email ?? null),
    alternatePhone: cleanAlt !== undefined ? cleanAlt : (existing?.alternatePhone ?? null),
    mobileCarrier: existing?.mobileCarrier ?? null,
    divisionId: existing?.divisionId,
    districtId: existing?.districtId ?? 47,
    upazilaId: existing?.upazilaId ?? 365,
    postCode: existing?.postCode ?? '',
    postOffice: existing?.postOffice,
    recipientCity: existing?.recipientCity ?? '',
    recipientZone: existing?.recipientZone ?? '',
    recipientArea: existing?.recipientArea ?? '',
    streetAddress: existing?.streetAddress ?? '',
    landmark: existing?.landmark ?? '',
    savedAddresses: existing?.savedAddresses ?? [],
    previousPhones: Array.from(prevPhones),
    updatedAt: nowIso,
  };
  if (oldKey !== nextKey) {
    delete erpState.customerProfiles[oldKey];
  }
  erpState.customerProfiles[nextKey] = nextProfile;
  writeErpState(erpState);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_GUEST_CUSTOMER_PROFILE_UPDATED',
    targetType: 'customer',
    targetId: `GUEST-${nextPhone}`,
    summaryBn: `গেস্ট গ্রাহক (${oldPhone}${oldPhone !== nextPhone ? ` → ${nextPhone}` : ''})-এর প্রোফাইল আপডেট করা হয়েছে (পূর্বের অর্ডার অপরিবর্তিত)। কারণ: ${cleanReason}`,
    metadata: {
      oldPhone,
      newPhone: nextPhone,
      fullName: nextProfile.fullName,
      email: nextProfile.email ?? null,
      alternatePhone: nextProfile.alternatePhone ?? null,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    statusCode: 200,
    profile: {
      profileKey: nextKey,
      phone: nextPhone,
      previousPhones: nextProfile.previousPhones ?? [],
      fullName: nextProfile.fullName,
      email: nextProfile.email ?? null,
      alternatePhone: nextProfile.alternatePhone ?? null,
      savedAddresses: normalizeSavedAddressList(nextProfile, nowIso),
      updatedAt: nowIso,
    },
  };
}

export function adminPromoteGuestToCustomerWithAudit(
  ctx: ActorSecurityContext,
  input: {
    guestPhone: string;
    fullName: string;
    phone?: string;
    email?: string | null;
    temporaryPassword?: string;
    reasonBn: string;
  },
): {
  success: boolean;
  statusCode: number;
  code?: string;
  errorBn?: string;
  conflictingCustomerPublicId?: string;
  customer?: SanitizedCustomerPrincipalDTO;
  oneTimeTemporaryPassword?: string;
} {
  if (!IDENTITY_EDIT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      errorBn: 'গেস্ট গ্রাহককে নিবন্ধিত অ্যাকাউন্টে রূপান্তর করার অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      code: 'REASON_REQUIRED',
      errorBn: 'অ্যাকাউন্ট তৈরির কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }
  const originGuestPhone = normalizePhone(input.guestPhone);
  if (!originGuestPhone) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক ১১ সংখ্যার গেস্ট মোবাইল নম্বর দিন।',
    };
  }
  const targetPhone = input.phone ? normalizePhone(input.phone) : originGuestPhone;
  if (!targetPhone) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক ১১ সংখ্যার নতুন মোবাইল নম্বর দিন।',
    };
  }

  const created = adminCreateCustomerFromGuest({
    fullName: input.fullName,
    phone: targetPhone,
    email: input.email,
    temporaryPassword: input.temporaryPassword,
  });
  if (!created.success || !created.customer) {
    const status =
      created.code === 'PHONE_CONFLICT' || created.code === 'EMAIL_CONFLICT' ? 409 : 400;
    return {
      success: false,
      statusCode: status,
      code: created.code,
      conflictingCustomerPublicId: created.conflictingCustomerPublicId,
      errorBn: created.errorBn ?? 'গেস্ট গ্রাহক থেকে অ্যাকাউন্ট তৈরি করা যায়নি।',
    };
  }

  // Carry over saved guest addresses without rewriting historical orders.
  const erpState = readErpState();
  erpState.customerProfiles = erpState.customerProfiles ?? {};
  const guestKey = guestProfileKeyForPhone(originGuestPhone);
  const guestProfile = erpState.customerProfiles[guestKey];
  const nowIso = new Date().toISOString();
  if (guestProfile) {
    erpState.customerProfiles[created.customer.customerId] = {
      ...guestProfile,
      customerId: created.customer.customerId,
      customerPublicId: created.customer.customerPublicId,
      fullName: created.customer.fullName,
      phone: created.customer.phone,
      email: created.customer.email,
      savedAddresses: normalizeSavedAddressList(guestProfile, nowIso),
      updatedAt: nowIso,
    };
    delete erpState.customerProfiles[guestKey];
    writeErpState(erpState);
  }

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_GUEST_PROMOTED_TO_CUSTOMER',
    targetType: 'customer',
    targetId: created.customer.customerPublicId,
    summaryBn: `গেস্ট গ্রাহক (${originGuestPhone})-কে নিবন্ধিত অ্যাকাউন্ট ${created.customer.customerPublicId}-এ রূপান্তর করা হয়েছে। কারণ: ${cleanReason}`,
    metadata: {
      originGuestPhone,
      customerId: created.customer.customerId,
      customerPublicId: created.customer.customerPublicId,
      phone: created.customer.phone,
      email: created.customer.email,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    statusCode: 201,
    customer: created.customer,
    oneTimeTemporaryPassword: created.oneTimeTemporaryPassword,
  };
}

export async function adminRequestCustomerPhoneEditOtp(
  ctx: ActorSecurityContext,
  input: { customerId: string; newPhone: string },
): Promise<{
  success: boolean;
  statusCode: number;
  code?: string;
  errorBn?: string;
  conflictingCustomerPublicId?: string;
  channelUsed?: 'sms' | 'email';
  deliveryStatus?: string;
  fallbackUsed?: boolean;
  expiresInSeconds?: number;
  retryAfterSeconds?: number;
  sandboxOtpCode?: string;
}> {
  if (!IDENTITY_EDIT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      errorBn: 'গ্রাহকের ফোন নম্বর পরিবর্তনের ওটিপি পাঠানোর অনুমতি আপনার রোলের নেই।',
    };
  }
  const target = getCustomerPrincipalById(input.customerId);
  if (!target) {
    return {
      success: false,
      statusCode: 404,
      code: 'NOT_FOUND',
      errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।',
    };
  }
  const normalizedPhone = normalizePhone(input.newPhone);
  if (!normalizedPhone) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX)।',
    };
  }
  const conflict = listCustomerPrincipals().find(
    (p) => p.customerId !== target.customerId && p.phone === normalizedPhone,
  );
  if (conflict) {
    return {
      success: false,
      statusCode: 409,
      code: 'PHONE_CONFLICT',
      conflictingCustomerPublicId: conflict.customerPublicId,
      errorBn: `এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি গ্রাহক অ্যাকাউন্টে (${conflict.customerPublicId}) নিবন্ধিত আছে। ওভাররাইট বা অটো-মার্জ করা যাবে না।`,
    };
  }

  const dispatch = await dispatchCustomerOtp({
    purpose: 'admin_phone_edit',
    targetKey: `${target.customerId}:${normalizedPhone}`,
    phone: normalizedPhone,
    email: target.email,
    customerId: target.customerId,
    metadata: {
      actorUsername: ctx.username,
      customerPublicId: target.customerPublicId,
    },
  });

  if (!dispatch.success) {
    return {
      success: false,
      statusCode: dispatch.retryAfterSeconds ? 429 : 400,
      errorBn: dispatch.errorBn ?? 'ওটিপি পাঠানো যায়নি।',
      retryAfterSeconds: dispatch.retryAfterSeconds,
    };
  }

  return {
    success: true,
    statusCode: 200,
    channelUsed: dispatch.channelUsed,
    deliveryStatus: dispatch.deliveryStatus,
    fallbackUsed: dispatch.fallbackUsed,
    expiresInSeconds: dispatch.expiresInSeconds,
    sandboxOtpCode: dispatch.sandboxOtpCode,
  };
}

export async function adminUpdateCustomerIdentityWithOtp(
  ctx: ActorSecurityContext,
  input: {
    customerId: string;
    fullName?: string;
    phone?: string;
    email?: string | null;
    otpCode?: string;
    skipOtpOverride?: boolean;
    reasonBn: string;
  },
): Promise<{
  success: boolean;
  statusCode: number;
  code?: string;
  errorBn?: string;
  conflictingCustomerPublicId?: string;
  customer?: SanitizedCustomerPrincipalDTO;
  before?: { fullName: string; phone: string; email: string | null };
}> {
  if (!IDENTITY_EDIT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      errorBn: 'গ্রাহকের নাম বা প্রাইমারি ফোন পরিবর্তনের অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      code: 'REASON_REQUIRED',
      errorBn: 'তথ্য পরিবর্তনের স্পষ্ট কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }
  const existing = getCustomerPrincipalById(input.customerId);
  if (!existing) {
    return {
      success: false,
      statusCode: 404,
      code: 'NOT_FOUND',
      errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।',
    };
  }

  const normalizedPhone = input.phone !== undefined ? normalizePhone(input.phone) : null;
  if (input.phone !== undefined && !normalizedPhone) {
    return {
      success: false,
      statusCode: 400,
      code: 'INVALID_PHONE',
      errorBn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX)।',
    };
  }

  const isPhoneChanging = Boolean(normalizedPhone && normalizedPhone !== existing.phone);
  const canOverrideOtp =
    input.skipOtpOverride === true && HIGH_PRIVILEGE_ADMIN_ROLES.has(ctx.roleSlug);
  if (input.skipOtpOverride === true && !HIGH_PRIVILEGE_ADMIN_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      errorBn: 'ওটিপি ছাড়া ফোন নম্বর পরিবর্তনের অনুমতি শুধুমাত্র সুপার অ্যাডমিন ও অ্যাডমিনের রয়েছে।',
    };
  }

  let otpVerifiedForChange = false;
  if (isPhoneChanging && normalizedPhone) {
    // Verify conflict before OTP check so duplicate conflict is surfaced clearly
    const conflict = listCustomerPrincipals().find(
      (p) => p.customerId !== existing.customerId && p.phone === normalizedPhone,
    );
    if (conflict) {
      return {
        success: false,
        statusCode: 409,
        code: 'PHONE_CONFLICT',
        conflictingCustomerPublicId: conflict.customerPublicId,
        errorBn: `এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি গ্রাহক অ্যাকাউন্টে (${conflict.customerPublicId}) নিবন্ধিত আছে। অটো-মার্জ বা ওভাররাইট করা যাবে না।`,
      };
    }

    if (!canOverrideOtp) {
      const submittedOtp = (input.otpCode ?? '').trim();
      if (!/^\d{6}$/.test(submittedOtp)) {
        return {
          success: false,
          statusCode: 400,
          code: 'OTP_REQUIRED',
          errorBn: 'প্রাইমারি ফোন নম্বর পরিবর্তনের জন্য ৬ সংখ্যার যাচাইকৃত ওটিপি কোড আবশ্যক।',
        };
      }
      const verified = verifyCustomerOtp({
        purpose: 'admin_phone_edit',
        targetKey: `${existing.customerId}:${normalizedPhone}`,
        submittedOtp,
        customerId: existing.customerId,
      });
      if (!verified.valid) {
        return {
          success: false,
          statusCode: 400,
          code: 'INVALID_OTP',
          errorBn: verified.errorBn ?? 'ওটিপি কোড সঠিক নয় বা মেয়াদ শেষ হয়েছে।',
        };
      }
      otpVerifiedForChange = true;
    }
  }

  const res = adminUpdateCustomerIdentity({
    customerId: existing.customerId,
    fullName: input.fullName,
    phone: normalizedPhone ?? undefined,
    email: input.email,
  });

  if (!res.success || !res.after || !res.before) {
    const isConflict = res.code === 'PHONE_CONFLICT' || res.code === 'EMAIL_CONFLICT';
    return {
      success: false,
      statusCode: isConflict ? 409 : 400,
      code: res.code,
      conflictingCustomerPublicId: res.conflictingCustomerPublicId,
      errorBn: res.errorBn ?? 'গ্রাহকের তথ্য আপডেট করা যায়নি।',
    };
  }

  // Sync canonical customer identity in ERP store while keeping historical order snapshots & USER-xxxxxx intact
  syncCustomerIdentityInStore({
    customerId: res.after.customerId,
    customerPublicId: res.after.customerPublicId,
    fullName: res.after.fullName,
    phone: res.after.phone,
    email: res.after.email,
  });

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_CUSTOMER_IDENTITY_UPDATED',
    targetType: 'customer',
    targetId: res.after.customerPublicId,
    summaryBn: `গ্রাহক ${res.after.customerPublicId}-এর তথ্য আপডেট: নাম "${res.before.fullName}" → "${res.after.fullName}", ফোন "${res.before.phone}" → "${res.after.phone}", ইমেইল "${res.before.email ?? 'নেই'}" → "${res.after.email ?? 'নেই'}"${canOverrideOtp && isPhoneChanging ? ' (অ্যাডমিন ওটিপি ওভাররাইড)' : ''}। কারণ: ${cleanReason}`,
    metadata: {
      customerId: res.after.customerId,
      customerPublicId: res.after.customerPublicId,
      oldFullName: res.before.fullName,
      newFullName: res.after.fullName,
      oldPhone: res.before.phone,
      newPhone: res.after.phone,
      oldEmail: res.before.email,
      newEmail: res.after.email,
      otpVerified: otpVerifiedForChange,
      skipOtpOverride: canOverrideOtp && isPhoneChanging,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  await sendCustomerSecurityAlert({
    phone: res.after.phone,
    email: res.after.email,
    referenceId: res.after.customerPublicId,
    subjectBn: `Panchabindu — অ্যাকাউন্ট তথ্য আপডেট (${res.after.customerPublicId})`,
    smsText: `Panchabindu: Apnar account (${res.after.customerPublicId}) er nam/phone admin verification-er madhyome update hoyeche. Apni na jana thakle support-e jogajog korun.`,
    emailText: `আপনার পঞ্চবিন্দু অ্যাকাউন্ট (${res.after.customerPublicId})-এর নিবন্ধিত নাম বা প্রাইমারি ফোন নম্বর অ্যাডমিন যাচাইয়ের মাধ্যমে আপডেট করা হয়েছে।\nনতুন নাম: ${res.after.fullName}\nনতুন ফোন: ${res.after.phone}\nকারণ: ${cleanReason}`,
  });

  return {
    success: true,
    statusCode: 200,
    customer: res.after,
    before: res.before,
  };
}

export async function adminResetCustomerPasswordWithAudit(
  ctx: ActorSecurityContext,
  input: { customerId: string; temporaryPassword: string; reasonBn: string },
): Promise<{
  success: boolean;
  statusCode: number;
  errorBn?: string;
  customer?: SanitizedCustomerPrincipalDTO;
}> {
  if (!IDENTITY_EDIT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      errorBn: 'গ্রাহকের পাসওয়ার্ড রিসেট করার অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      errorBn: 'পাসওয়ার্ড রিসেটের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }

  const res = adminResetCustomerPassword({
    customerId: input.customerId,
    temporaryPassword: input.temporaryPassword,
  });
  if (!res.success || !res.customer) {
    return {
      success: false,
      statusCode: 400,
      errorBn: res.errorBn ?? 'পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে।',
    };
  }

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_CUSTOMER_PASSWORD_RESET',
    targetType: 'customer',
    targetId: res.customer.customerPublicId,
    summaryBn: `গ্রাহক ${res.customer.customerPublicId}-এর জন্য অস্থায়ী পাসওয়ার্ড সেট ও সকল সেশন রিসেট করা হয়েছে। কারণ: ${cleanReason}`,
    metadata: {
      customerId: res.customer.customerId,
      customerPublicId: res.customer.customerPublicId,
      mustChangePassword: true,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  await sendCustomerSecurityAlert({
    phone: res.customer.phone,
    email: res.customer.email,
    referenceId: res.customer.customerPublicId,
    subjectBn: `Panchabindu — পাসওয়ার্ড রিসেট সম্পন্ন (${res.customer.customerPublicId})`,
    smsText: `Panchabindu: Apnar account (${res.customer.customerPublicId}) er temporary password admin set korechen. Login kore notun password set korun.`,
    emailText: `আপনার পঞ্চবিন্দু অ্যাকাউন্ট (${res.customer.customerPublicId})-এর পাসওয়ার্ড অ্যাডমিন সহায়তায় রিসেট করা হয়েছে। অনুগ্রহ করে লগইন করে নতুন পাসওয়ার্ড সেট করুন।`,
  });

  return { success: true, statusCode: 200, customer: res.customer };
}

export async function adminSetCustomerStatusWithAudit(
  ctx: ActorSecurityContext,
  input: {
    customerId: string;
    accountStatus: 'active' | 'suspended' | 'blocked';
    reasonBn: string;
  },
): Promise<{
  success: boolean;
  statusCode: number;
  errorBn?: string;
  customer?: SanitizedCustomerPrincipalDTO;
}> {
  if (!HIGH_PRIVILEGE_ADMIN_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      errorBn: 'গ্রাহক অ্যাকাউন্ট সাসপেন্ড/ব্লক করার অনুমতি কেবল অ্যাডমিনের রয়েছে।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      errorBn: 'অ্যাকাউন্ট স্ট্যাটাস পরিবর্তনের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }

  const res = adminSetCustomerAccountStatus({
    customerId: input.customerId,
    accountStatus: input.accountStatus,
  });
  if (!res.success || !res.customer) {
    return {
      success: false,
      statusCode: 400,
      errorBn: res.errorBn ?? 'অ্যাকাউন্ট স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে।',
    };
  }

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_CUSTOMER_STATUS_CHANGED',
    targetType: 'customer',
    targetId: res.customer.customerPublicId,
    summaryBn: `গ্রাহক ${res.customer.customerPublicId}-এর অ্যাকাউন্ট স্ট্যাটাস "${res.previousStatus}" → "${input.accountStatus}" করা হয়েছে। কারণ: ${cleanReason}`,
    metadata: {
      customerId: res.customer.customerId,
      customerPublicId: res.customer.customerPublicId,
      previousStatus: res.previousStatus,
      nextStatus: input.accountStatus,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  await sendCustomerSecurityAlert({
    phone: res.customer.phone,
    email: res.customer.email,
    referenceId: res.customer.customerPublicId,
    subjectBn: `Panchabindu — অ্যাকাউন্ট স্ট্যাটাস আপডেট (${res.customer.customerPublicId})`,
    smsText: `Panchabindu: Apnar account (${res.customer.customerPublicId}) status "${input.accountStatus}" kora hoyeche. Bistarito jante support-e jogajog korun.`,
    emailText: `আপনার পঞ্চবিন্দু অ্যাকাউন্ট (${res.customer.customerPublicId})-এর স্ট্যাটাস "${input.accountStatus}" করা হয়েছে। কারণ: ${cleanReason}`,
  });

  return { success: true, statusCode: 200, customer: res.customer };
}

export async function adminDisableCustomerMfaWithAudit(
  ctx: ActorSecurityContext,
  input: { customerId: string; reasonBn: string },
): Promise<{
  success: boolean;
  statusCode: number;
  errorBn?: string;
  customer?: SanitizedCustomerPrincipalDTO;
}> {
  if (!HIGH_PRIVILEGE_ADMIN_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      errorBn: 'গ্রাহকের 2FA নিষ্ক্রিয় করার অনুমতি কেবল অ্যাডমিনের রয়েছে।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      errorBn: '2FA নিষ্ক্রিয় করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।',
    };
  }

  const res = adminDisableCustomerMfa({ customerId: input.customerId });
  if (!res.success || !res.customer) {
    return {
      success: false,
      statusCode: 400,
      errorBn: res.errorBn ?? '2FA নিষ্ক্রিয় করা যায়নি।',
    };
  }

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_CUSTOMER_2FA_DISABLED',
    targetType: 'customer',
    targetId: res.customer.customerPublicId,
    summaryBn: `গ্রাহক ${res.customer.customerPublicId}-এর 2FA অ্যাডমিন সহায়তায় বন্ধ করা হয়েছে। কারণ: ${cleanReason}`,
    metadata: {
      customerId: res.customer.customerId,
      customerPublicId: res.customer.customerPublicId,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  await sendCustomerSecurityAlert({
    phone: res.customer.phone,
    email: res.customer.email,
    referenceId: res.customer.customerPublicId,
    subjectBn: `Panchabindu — 2FA নিষ্ক্রিয় করা হয়েছে (${res.customer.customerPublicId})`,
    smsText: `Panchabindu: Apnar account (${res.customer.customerPublicId}) er 2FA admin support-er madhyome bondho kora hoyeche.`,
    emailText: `আপনার পঞ্চবিন্দু অ্যাকাউন্ট (${res.customer.customerPublicId})-এর 2FA অ্যাডমিন সহায়তায় নিষ্ক্রিয় করা হয়েছে। কারণ: ${cleanReason}`,
  });

  return { success: true, statusCode: 200, customer: res.customer };
}

export function adminSetOrderReturnWindowOverride(
  ctx: ActorSecurityContext,
  input: { orderNo: string; reasonBn: string },
): { success: boolean; statusCode: number; errorBn?: string } {
  if (!RETURN_OVERRIDE_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      errorBn: 'রিটার্ন সময়সীমা ওভাররাইড করার অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      errorBn: 'রিটার্ন ওভাররাইডের স্পষ্ট কারণ লিখুন।',
    };
  }

  const erpState = readErpState();
  const order = erpState.orders.find((o) => o.orderNo === input.orderNo);
  if (!order) {
    return {
      success: false,
      statusCode: 404,
      errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
    };
  }

  const nowIso = new Date().toISOString();
  order.returnPolicyOverrideAt = nowIso;
  order.returnPolicyOverrideBy = ctx.username;
  order.returnPolicyOverrideReason = cleanReason;
  order.updatedAt = nowIso;
  writeErpState(erpState);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_RETURN_WINDOW_OVERRIDE',
    targetType: 'order',
    targetId: order.orderNo,
    summaryBn: `অর্ডার ${order.orderNo}-এর রিটার্ন সময়সীমা বিশেষ অনুমোদনে উন্মুক্ত করা হয়েছে। কারণ: ${cleanReason}`,
    metadata: {
      orderNo: order.orderNo,
      customerPublicId: order.customerPublicId ?? null,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, statusCode: 200 };
}

export function adminSettleOrderReturnRefund(
  ctx: ActorSecurityContext,
  input: {
    orderNo: string;
    refundAmountPoisha: number;
    courierDeductionPoisha: number;
    reasonBn: string;
    lineReturns?: Array<{ itemId?: string; variantId?: string; returnedQty: number; refundedPoisha: number }>;
  },
): {
  success: boolean;
  statusCode: number;
  errorBn?: string;
  summary?: {
    orderNo: string;
    totalPayablePoisha: number;
    refundAmountPoisha: number;
    courierDeductionPoisha: number;
    netPaidPoisha: number;
  };
} {
  if (!REFUND_SETTLEMENT_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      errorBn: 'রিটার্ন রিফান্ড ও কুরিয়ার কর্তন নিষ্পত্তির অনুমতি আপনার রোলের নেই।',
    };
  }
  const cleanReason = input.reasonBn.trim();
  if (cleanReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      errorBn: 'রিফান্ড সমন্বয়ের কারণ লিখুন।',
    };
  }
  const refundPoisha = Math.round(input.refundAmountPoisha);
  const courierDeductPoisha = Math.round(input.courierDeductionPoisha);
  if (
    !Number.isFinite(refundPoisha) ||
    !Number.isFinite(courierDeductPoisha) ||
    refundPoisha < 0 ||
    courierDeductPoisha < 0
  ) {
    return {
      success: false,
      statusCode: 400,
      errorBn: 'রিফান্ড ও কুরিয়ার কর্তনের পরিমাণ ঋণাত্মক হতে পারবে না।',
    };
  }

  const erpState = readErpState();
  const order = erpState.orders.find((o) => o.orderNo === input.orderNo);
  if (!order) {
    return {
      success: false,
      statusCode: 404,
      errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
    };
  }

  if (refundPoisha + courierDeductPoisha > order.totalPayablePoisha) {
    return {
      success: false,
      statusCode: 400,
      errorBn: 'রিফান্ড ও কুরিয়ার কর্তনের যোগফল মূল অর্ডারের মোট মূল্যের চেয়ে বেশি হতে পারবে না।',
    };
  }

  const nowIso = new Date().toISOString();
  const prevRefund = order.refundAmountPoisha ?? 0;
  const prevDeduction = order.courierDeductionPoisha ?? 0;
  const netPaidPoisha = Math.max(0, order.totalPayablePoisha - refundPoisha);

  order.refundAmountPoisha = refundPoisha;
  order.courierDeductionPoisha = courierDeductPoisha;
  order.netPaidPoisha = netPaidPoisha;
  if (refundPoisha >= order.totalPayablePoisha && order.totalPayablePoisha > 0) {
    order.paymentStatus = 'refunded';
  }
  if (input.lineReturns && input.lineReturns.length > 0) {
    const orderLinesForOrder = (erpState.orderLines ?? []).filter(
      (line) => line.orderId === order.id,
    );
    for (const lr of input.lineReturns) {
      const targetItem = orderLinesForOrder.find(
        (it) =>
          (lr.variantId && it.variantId === lr.variantId) ||
          (lr.itemId && (it.variantId === lr.itemId || it.productId === lr.itemId)),
      );
      if (targetItem) {
        const clampedQty = Math.max(0, Math.min(targetItem.quantity, Math.round(lr.returnedQty)));
        const clampedRefund = Math.max(
          0,
          Math.min(targetItem.lineSubtotalPoisha, Math.round(lr.refundedPoisha)),
        );
        targetItem.returnedQty = clampedQty;
        targetItem.refundedPoisha = clampedRefund;
        if (clampedQty > 0) {
          targetItem.itemStatus = 'returned';
        }
      }
    }
  }
  order.updatedAt = nowIso;
  writeErpState(erpState);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_RETURN_REFUND_SETTLED',
    targetType: 'order',
    targetId: order.orderNo,
    summaryBn: `অর্ডার ${order.orderNo}-এর রিটার্ন রিফান্ড নিষ্পত্তি: রিফান্ড ৳${(refundPoisha / 100).toFixed(2)}, কুরিয়ার কর্তন ৳${(courierDeductPoisha / 100).toFixed(2)}, নিট পরিশোধিত ৳${(netPaidPoisha / 100).toFixed(2)}। কারণ: ${cleanReason}`,
    metadata: {
      orderNo: order.orderNo,
      invoiceNo: order.invoiceNo ?? null,
      originalTotalPayablePoisha: order.totalPayablePoisha,
      previousRefundAmountPoisha: prevRefund,
      previousCourierDeductionPoisha: prevDeduction,
      refundAmountPoisha: refundPoisha,
      courierDeductionPoisha: courierDeductPoisha,
      netPaidPoisha,
      reasonBn: cleanReason,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    statusCode: 200,
    summary: {
      orderNo: order.orderNo,
      totalPayablePoisha: order.totalPayablePoisha,
      refundAmountPoisha: refundPoisha,
      courierDeductionPoisha: courierDeductPoisha,
      netPaidPoisha,
    },
  };
}

export function adminUpdateReturnWindowHours(
  ctx: ActorSecurityContext,
  input: { returnWindowHours: number },
): { success: boolean; statusCode: number; errorBn?: string; returnWindowHours?: number } {
  if (!HIGH_PRIVILEGE_ADMIN_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      errorBn: 'রিটার্ন সময়সীমা নীতি পরিবর্তনের অনুমতি কেবল অ্যাডমিনের রয়েছে।',
    };
  }
  const hours = Math.round(input.returnWindowHours);
  if (!Number.isFinite(hours) || hours < 1 || hours > 720) {
    return {
      success: false,
      statusCode: 400,
      errorBn: 'রিটার্ন সময়সীমা ১ থেকে ৭২০ ঘণ্টার মধ্যে হতে হবে।',
    };
  }

  const erpState = readErpState();
  const previousHours = erpState.siteSettings.returnWindowHours ?? 24;
  erpState.siteSettings.returnWindowHours = hours;
  writeErpState(erpState);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_RETURN_WINDOW_HOURS_UPDATED',
    targetType: 'settings',
    targetId: 'returnWindowHours',
    summaryBn: `গ্লোবাল রিটার্ন সময়সীমা ${previousHours} ঘণ্টা → ${hours} ঘণ্টা আপডেট করা হয়েছে।`,
    metadata: { previousHours, returnWindowHours: hours },
  });
  writeAdminStore(adminStore);

  return { success: true, statusCode: 200, returnWindowHours: hours };
}

export function adminModerateCustomerReview(
  ctx: ActorSecurityContext,
  input: {
    reviewId: string;
    moderationStatus: 'approved' | 'hidden' | 'pending';
    noteBn?: string;
  },
): { success: boolean; statusCode: number; errorBn?: string; review?: ProductReviewRecord } {
  if (!REVIEW_MODERATION_ROLES.has(ctx.roleSlug)) {
    return {
      success: false,
      statusCode: 403,
      errorBn: 'গ্রাহক রিভিউ মডারেট করার অনুমতি আপনার রোলের নেই।',
    };
  }
  const erpState = readErpState();
  const target = (erpState.reviews ?? []).find((r) => r.id === input.reviewId);
  if (!target) {
    return {
      success: false,
      statusCode: 404,
      errorBn: 'রিভিউটি খুঁজে পাওয়া যায়নি।',
    };
  }
  const prevStatus = target.moderationStatus ?? 'approved';
  const nowIso = new Date().toISOString();
  target.moderationStatus = input.moderationStatus;
  target.moderatedBy = ctx.username;
  target.moderatedAt = nowIso;
  writeErpState(erpState);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ADMIN_REVIEW_MODERATED',
    targetType: 'review',
    targetId: target.id,
    summaryBn: `রিভিউ ${target.id} (${target.purchaseOrderNo ?? target.productId}) "${prevStatus}" → "${input.moderationStatus}" করা হয়েছে।`,
    metadata: {
      reviewId: target.id,
      orderNo: target.purchaseOrderNo ?? null,
      productId: target.productId,
      previousStatus: prevStatus,
      nextStatus: input.moderationStatus,
      noteBn: input.noteBn?.trim() || null,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, statusCode: 200, review: target };
}
