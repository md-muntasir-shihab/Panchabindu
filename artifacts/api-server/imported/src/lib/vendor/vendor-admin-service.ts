// src/lib/vendor/vendor-admin-service.ts
// Super-admin unified vendor command service:
//   - Unified vendor directory + financial balances + store-wide accounting overview
//   - Per-vendor Capability & Visibility matrix controls
//   - Validated CSV & JSON bulk export and 2-step dry-run/commit bulk import

import crypto from 'node:crypto';
import {
  adminResetUserSecurity,
  appendImmutableAuditLog,
  createAdminUserBySuperAdmin,
  readAdminStore,
  updateAdminUserBySuperAdmin,
  writeAdminStore,
  type SanitizedAdminUserDTO,
} from '../admin/phase4a-service';
import {
  adminDirectVendorSettlement,
  readPhase4BStore,
  recordManualVendorLedgerEntry,
  submitVendorOnboarding15Q,
  VENDOR_ONBOARDING_15_QUESTIONS,
  writePhase4BStore,
  type VendorProfileRecord,
} from '../admin/phase4b-service';
import { readPhase7Store } from '../admin/phase7-service';
import { readErpState } from '../db/repository';
import { computeVendorEscrowBalance, parseTakaStringToPoisha } from '../money';
import type { ActorSecurityContext } from '../../types/permissions';
import type { Poisha, VendorEscrowBalance } from '../../types/domain';
import type { EscrowBucket, VendorStatus } from '../../types/database.types';
import {
  getVendorCapabilities,
  getVendorRestrictionNote,
  getVendorVisibility,
  resetVendorControls,
  setVendorCapabilities,
  setVendorVisibility,
  VENDOR_CAPABILITY_LABELS,
  VENDOR_VISIBILITY_LABELS,
  type VendorCapabilityFlags,
  type VendorVisibilityFlags,
} from './vendor-control';
import {
  buildCsvDocument,
  computeVendorFinancialTotals,
  computeVendorBalanceWithPayouts,
  maskPayoutAccount,
  parseBulkCsvRows,
} from './vendor-financial-core';
import { getAdminVendorCommissionHistory } from './vendor-commission-service';
import {
  listVendorRequests,
  updateVendorRequest,
  type VendorSelfServiceRequestRecord,
} from './vendor-request-store';

export interface AdminVendorRowDTO {
  vendorId: string;
  vendorCode: string;
  businessNameBn: string;
  businessNameEn: string;
  ownerNameBn: string;
  contactPhone: string;
  status: VendorStatus;
  escrowHoldDaysOverride: number | null;
  payoutMethodBn: string;
  payoutAccountNo: string;
  createdAt: string;
  capabilities: VendorCapabilityFlags;
  visibility: VendorVisibilityFlags;
  restrictionNoteBn: string | null;
  balance: VendorEscrowBalance;
  totalEarnedPoisha: Poisha;
  totalPaidPoisha: Poisha;
  totalOwedPoisha: Poisha;
  activeProducts: number;
  totalProducts: number;
  pendingRequests: number;
  pendingPayouts: number;
  linkedUsers: Array<{
    userId: string;
    username: string;
    email: string | null;
    phone: string | null;
    displayNameBn: string;
    displayNameEn: string;
    isActive: boolean;
    mustChangePassword: boolean;
    totpEnrolled: boolean;
    require2fa: boolean;
    maxDiscountBp: number;
    lockedUntilIso: string | null;
  }>;
}

export interface AdminVendorRequestDTO {
  requestId: string;
  kind: 'profile_update' | 'onboarding_update';
  status: 'pending_review' | 'approved' | 'rejected';
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  payload: Record<string, unknown>;
  requestedByUsername: string;
  createdAt: string;
  reviewedByUsername: string | null;
  reviewedAt: string | null;
  reviewNoteBn: string | null;
}

export interface AdminVendorOverviewTotalsDTO {
  totalVendors: number;
  activeVendors: number;
  pendingOnboardingVendors: number;
  suspendedVendors: number;
  pendingPoisha: Poisha;
  lockedPoisha: Poisha;
  availablePoisha: Poisha;
  payoutHoldPoisha: Poisha;
  clawbackDebtPoisha: Poisha;
  withdrawablePoisha: Poisha;
  totalEarnedPoisha: Poisha;
  totalPaidPoisha: Poisha;
  totalOwedPoisha: Poisha;
  outstandingPayoutRequestsPoisha: Poisha;
  totalCommissionPoisha: Poisha;
  totalNetSalesPoisha: Poisha;
  totalReturnDebitPoisha: Poisha;
  totalReturnCount: number;
  totalConsignmentLots: number;
  pendingStockLots: number;
  pendingStockUnits: number;
  pendingStockValuePoisha: Poisha;
  totalActiveProducts: number;
  totalStoreStockUnits: number;
  vendorInventory?: { activeSkus: number; units: number; costPoisha: number | null };
  orphanedHoldPoisha?: number;
  requestedPoisha?: number;
  approvedPoisha?: number;
  totalStoreStockCostPoisha: Poisha;
  payoutChannelBreakdown: Array<{
    methodBn: string;
    count: number;
    paidPoisha: Poisha;
    feePoisha: Poisha;
  }>;
}

export interface AdminVendorControlSnapshot {
  vendors: AdminVendorRowDTO[];
  requests: AdminVendorRequestDTO[];
  capabilityLabels: Array<{
    key: keyof VendorCapabilityFlags;
    labelBn: string;
    labelEn: string;
    hintBn: string;
    hintEn: string;
  }>;
  visibilityLabels: Array<{
    key: keyof VendorVisibilityFlags;
    labelBn: string;
    labelEn: string;
    hintBn: string;
    hintEn: string;
  }>;
  overviewTotals: AdminVendorOverviewTotalsDTO;
  globalRules: {
    globalDefaultCommissionBp: number;
    globalEscrowHoldDays: number;
    minPayoutRequestPoisha: number;
  };
}

export type AdminVendorBulkDataset = 'profiles' | 'payouts' | 'ledger';
export type AdminVendorBulkFormat = 'csv' | 'json';

export interface AdminVendorBulkRowReport {
  rowNumber: number;
  identifier: string;
  status: 'valid' | 'duplicate_skipped' | 'error';
  summaryBn: string;
  summaryEn: string;
}

export interface AdminVendorBulkImportResult {
  success: boolean;
  errorBn?: string;
  dataset: AdminVendorBulkDataset;
  format: AdminVendorBulkFormat;
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  duplicateSkippedCount: number;
  errorCount: number;
  committedCount: number;
  rows: AdminVendorBulkRowReport[];
}

function requireSuperAdmin(actor: ActorSecurityContext): { ok: true } | { ok: false; errorBn: string } {
  if (actor.roleSlug !== 'super_admin') {
    return { ok: false, errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ভেন্ডর নিয়ন্ত্রণ করতে পারবেন।' };
  }
  return { ok: true };
}

function auditAdminVendorAction(
  actor: ActorSecurityContext,
  actionCode: string,
  targetId: string,
  summaryBn: string,
  metadata: Record<string, unknown> = {}
): void {
  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: actor.userId,
    actorUsername: actor.username,
    actorRole: actor.roleSlug,
    actionCode,
    targetType: 'system',
    targetId,
    summaryBn,
    metadata,
  });
  writeAdminStore(adminStore);
}

function maskAdminRequestPayload(payload: Record<string, unknown>): Record<string, unknown> {
  if (typeof payload.payoutAccountNo !== 'string' || !payload.payoutAccountNo.trim()) {
    return payload;
  }
  return { ...payload, payoutAccountNo: maskPayoutAccount(payload.payoutAccountNo) };
}

function toAdminRequestDTO(request: VendorSelfServiceRequestRecord): AdminVendorRequestDTO {
  return {
    requestId: request.requestId,
    kind: request.kind,
    status: request.status,
    vendorId: request.vendorId,
    vendorCode: request.vendorCode,
    vendorNameBn: request.vendorNameBn,
    payload: maskAdminRequestPayload(request.payload),
    requestedByUsername: request.requestedByUsername,
    createdAt: request.createdAt,
    reviewedByUsername: request.reviewedByUsername,
    reviewedAt: request.reviewedAt,
    reviewNoteBn: request.reviewNoteBn,
  };
}

export function getAdminVendorControlSnapshot(): AdminVendorControlSnapshot {
  const erp = readErpState();
  const p4b = readPhase4BStore();
  const p7 = readPhase7Store();
  const adminStore = readAdminStore();
  const requests = listVendorRequests();
  const commissionSummary = getAdminVendorCommissionHistory({ limit: 1 });

  let orphanedHoldPoisha = 0;
  const vendors: AdminVendorRowDTO[] = p4b.vendors.map((vendor: VendorProfileRecord) => {
    const entries = p4b.vendorLedger.filter((entry) => entry.vendorId === vendor.vendorId);
    const payouts = p4b.payoutRequests.filter((payout) => payout.vendorId === vendor.vendorId);
    const ownProducts = erp.products.filter((product) => product.vendorId === vendor.vendorId);
    const balance = computeVendorBalanceWithPayouts(vendor.vendorId, entries, payouts);
    const financialTotals = computeVendorFinancialTotals({
      balance,
      entries,
      payouts,
    });

    orphanedHoldPoisha += financialTotals.orphanedHoldPoisha ?? 0;
    return {
      vendorId: vendor.vendorId,
      vendorCode: vendor.vendorCode,
      businessNameBn: vendor.businessNameBn,
      businessNameEn: vendor.businessNameEn,
      ownerNameBn: vendor.ownerNameBn,
      contactPhone: vendor.contactPhone,
      status: vendor.status,
      escrowHoldDaysOverride: vendor.escrowHoldDaysOverride,
      payoutMethodBn: vendor.payoutMethodBn,
      payoutAccountNo: vendor.payoutAccountNo,
      createdAt: vendor.createdAt,
      capabilities: getVendorCapabilities(vendor.vendorId),
      visibility: getVendorVisibility(vendor.vendorId),
      restrictionNoteBn: getVendorRestrictionNote(vendor.vendorId),
      balance,
      totalEarnedPoisha: financialTotals.totalEarnedPoisha,
      totalPaidPoisha: financialTotals.totalPaidPoisha,
      totalOwedPoisha: financialTotals.totalOwedPoisha,
      activeProducts: ownProducts.filter((product) => product.status === 'active').length,
      totalProducts: ownProducts.length,
      pendingRequests: requests.filter(
        (request) => request.vendorId === vendor.vendorId && request.status === 'pending_review'
      ).length,
      pendingPayouts: payouts.filter(
        (payout) => payout.status === 'requested' || payout.status === 'approved'
      ).length,
      linkedUsers: adminStore.users
        .filter((user) => user.vendorId === vendor.vendorId)
        .map((user) => ({
          userId: user.userId,
          username: user.username,
          email: user.email ?? null,
          phone: user.phone ?? null,
          displayNameBn: user.displayNameBn,
          displayNameEn: user.displayNameEn,
          isActive: user.isActive,
          mustChangePassword: user.mustChangePassword,
          totpEnrolled: user.totpEnrolled,
          require2fa: user.require2fa,
          maxDiscountBp: user.maxDiscountBp,
          lockedUntilIso: user.lockedUntilIso ?? null,
        })),
    };
  });

  const channelMap = new Map<string, { count: number; paidPoisha: Poisha; feePoisha: Poisha }>();
  let requestedPoisha = 0;
  let approvedPoisha = 0;
  for (const payout of p4b.payoutRequests) {
    if (payout.status === 'requested' || payout.status === 'approved') {
      if (payout.status === 'requested') requestedPoisha += payout.requestedAmountPoisha;
      else approvedPoisha += payout.requestedAmountPoisha;
    } else if (payout.status === 'paid') {
      const key = payout.payoutMethodBn || 'অন্যান্য';
      const bucket = channelMap.get(key) ?? { count: 0, paidPoisha: 0, feePoisha: 0 };
      bucket.count += 1;
      bucket.paidPoisha += payout.requestedAmountPoisha;
      bucket.feePoisha += payout.feePoisha ?? 0;
      channelMap.set(key, bucket);
    }
  }

  const vendorIds = new Set(vendors.map((v) => v.vendorId));
  const vendorInventory = { activeSkus: 0, units: 0, costPoisha: 0 as number | null };
  let totalStoreStockUnits = 0;
  let totalStoreStockCostPoisha = 0;
  let totalActiveProducts = 0;
  for (const product of erp.products) {
    if (product.status === 'active') totalActiveProducts += 1;
    for (const variant of product.variants) {
      const units = Math.max(0, variant.stockAvailable ?? 0);
      if (product.vendorId && vendorIds.has(product.vendorId)) {
        if (product.status === 'active') vendorInventory.activeSkus++;
        vendorInventory.units += units;
        if (units && variant.supplierCostPoisha == null) vendorInventory.costPoisha = null;
        else if (vendorInventory.costPoisha !== null) vendorInventory.costPoisha += units * (variant.supplierCostPoisha ?? 0);
      }
      totalStoreStockUnits += units;
      totalStoreStockCostPoisha += units * (variant.supplierCostPoisha ?? 0);
    }
  }

  let pendingStockLots = 0;
  let pendingStockUnits = 0;
  let pendingStockValuePoisha = 0;
  for (const lot of p7.consignmentLots) {
    if (lot.status === 'pending_qc') {
      pendingStockLots += 1;
      pendingStockUnits += lot.dispatchedQty;
      pendingStockValuePoisha += lot.dispatchedQty * lot.unitSupplierCostPoisha;
    }
  }

  const returnResolutions = p4b.returnResolutions ?? [];
  const overviewTotals: AdminVendorOverviewTotalsDTO = {
    totalVendors: vendors.length,
    activeVendors: vendors.filter((v) => v.status === 'active').length,
    pendingOnboardingVendors: vendors.filter((v) => v.status === 'pending_onboarding').length,
    suspendedVendors: vendors.filter((v) => v.status === 'suspended').length,
    pendingPoisha: vendors.reduce((s, v) => s + v.balance.pendingPoisha, 0),
    lockedPoisha: vendors.reduce((s, v) => s + v.balance.lockedPoisha, 0),
    availablePoisha: vendors.reduce((s, v) => s + v.balance.availablePoisha, 0),
    payoutHoldPoisha: vendors.reduce((s, v) => s + v.balance.payoutHoldPoisha, 0),
    clawbackDebtPoisha: vendors.reduce((s, v) => s + v.balance.clawbackDebtPoisha, 0),
    withdrawablePoisha: vendors.reduce((s, v) => s + v.balance.withdrawablePoisha, 0),
    totalEarnedPoisha: vendors.reduce((s, v) => s + v.totalEarnedPoisha, 0),
    totalPaidPoisha: vendors.reduce((s, v) => s + v.totalPaidPoisha, 0),
    totalOwedPoisha: vendors.reduce((s, v) => s + v.totalOwedPoisha, 0),
    vendorInventory,
    orphanedHoldPoisha,
    requestedPoisha,
    approvedPoisha,
    outstandingPayoutRequestsPoisha: requestedPoisha + approvedPoisha,
    totalCommissionPoisha: commissionSummary.totals.commissionPoisha,
    totalNetSalesPoisha: commissionSummary.totals.netSalePoisha,
    totalReturnDebitPoisha: returnResolutions.reduce((s, r) => s + r.vendorDebitPoisha, 0),
    totalReturnCount: returnResolutions.length,
    totalConsignmentLots: p7.consignmentLots.length,
    pendingStockLots,
    pendingStockUnits,
    pendingStockValuePoisha,
    totalActiveProducts,
    totalStoreStockUnits,
    totalStoreStockCostPoisha,
    payoutChannelBreakdown: [...channelMap.entries()]
      .map(([methodBn, stats]) => ({ methodBn, ...stats }))
      .sort((a, b) => b.paidPoisha - a.paidPoisha),
  };

  return {
    vendors,
    requests: requests.map(toAdminRequestDTO),
    capabilityLabels: VENDOR_CAPABILITY_LABELS,
    visibilityLabels: VENDOR_VISIBILITY_LABELS,
    overviewTotals,
    globalRules: {
      globalDefaultCommissionBp: erp.siteSettings.globalDefaultCommissionBp,
      globalEscrowHoldDays: erp.siteSettings.globalEscrowHoldDays,
      minPayoutRequestPoisha: erp.siteSettings.minPayoutRequestPoisha,
    },
  };
}

export function adminSetVendorCapabilities(
  actor: ActorSecurityContext,
  input: { vendorId: string; patch: Partial<VendorCapabilityFlags>; restrictionNoteBn?: string }
): { success: boolean; errorBn?: string; capabilities?: VendorCapabilityFlags } {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const vendor = readPhase4BStore().vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };

  const capabilities = setVendorCapabilities(
    vendor.vendorId,
    input.patch,
    actor.username,
    input.restrictionNoteBn
  );

  auditAdminVendorAction(
    actor,
    'VENDOR_CAPABILITIES_UPDATED',
    vendor.vendorCode,
    `${vendor.businessNameBn} (${vendor.vendorCode}) এর ভেন্ডর প্যানেল অনুমতি আপডেট হয়েছে।`,
    { capabilities }
  );

  return { success: true, capabilities };
}

export function adminSetVendorVisibility(
  actor: ActorSecurityContext,
  input: { vendorId: string; patch: Partial<VendorVisibilityFlags> }
): { success: boolean; errorBn?: string; visibility?: VendorVisibilityFlags } {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const vendor = readPhase4BStore().vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };

  const visibility = setVendorVisibility(vendor.vendorId, input.patch, actor.username);

  auditAdminVendorAction(
    actor,
    'VENDOR_VISIBILITY_UPDATED',
    vendor.vendorCode,
    `${vendor.businessNameBn} (${vendor.vendorCode}) এর ভেন্ডর প্যানেল দৃশ্যমানতা আপডেট হয়েছে।`,
    { visibility }
  );

  return { success: true, visibility };
}

export function adminResetVendorCapabilities(
  actor: ActorSecurityContext,
  input: { vendorId: string }
): {
  success: boolean;
  errorBn?: string;
  capabilities?: VendorCapabilityFlags;
  visibility?: VendorVisibilityFlags;
} {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const vendor = readPhase4BStore().vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };

  const capabilities = resetVendorControls(vendor.vendorId);
  const visibility = getVendorVisibility(vendor.vendorId);

  auditAdminVendorAction(
    actor,
    'VENDOR_CAPABILITIES_RESET',
    vendor.vendorCode,
    `${vendor.businessNameBn} (${vendor.vendorCode}) এর ভেন্ডর প্যানেল অনুমতি ও দৃশ্যমানতা ডিফল্টে ফেরানো হয়েছে।`,
    { capabilities, visibility }
  );

  return { success: true, capabilities, visibility };
}

export function adminUpdateVendorProfile(
  actor: ActorSecurityContext,
  input: {
    vendorId: string;
    businessNameBn?: string;
    businessNameEn?: string;
    ownerNameBn?: string;
    contactPhone?: string;
    payoutMethodBn?: string;
    payoutAccountNo?: string;
    escrowHoldDaysOverride?: number | null;
    status?: VendorStatus;
    activationReason?: string;
  }
): { success: boolean; errorBn?: string } {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const p4b = readPhase4BStore();
  const vendor = p4b.vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };
  if (input.status === 'closed' && vendor.status !== 'closed') {
    return { success: false, errorBn: 'অ্যাকাউন্ট বন্ধ করতে স্টক ও আর্থিক ক্লোজিং অডিট ব্যবহার করুন।' };
  }
  if (vendor.status === 'closed' && input.status && input.status !== 'closed') {
    return { success: false, errorBn: 'বন্ধ চুক্তি এই পদ্ধতিতে পুনরায় চালু করা যাবে না।' };
  }
  if (
    vendor.status === 'pending_onboarding' &&
    input.status &&
    !['pending_onboarding', 'active'].includes(input.status)
  ) {
    return {
      success: false,
      errorBn: 'অপেক্ষমাণ ভেন্ডরকে আগে পর্যালোচনা করুন; অ্যাকাউন্ট বন্ধ করতে ক্লোজিং অডিট ব্যবহার করুন।',
    };
  }
  if (vendor.status === 'pending_onboarding' && input.status === 'active') {
    const unanswered = VENDOR_ONBOARDING_15_QUESTIONS.some(
      (q) => (vendor.onboardingAnswers15?.[q.key] ?? '').trim().length < 2
    );
    if (unanswered) return { success: false, errorBn: 'ভেন্ডরের ১৫টি অনবোর্ডিং উত্তর জমা ও অনুমোদন করা প্রয়োজন।' };
    if (!vendor.onboardingApprovedAt) {
      return { success: false, errorBn: 'ভেন্ডর এখনো তার অনবোর্ডিং তথ্য অনুমোদন করেনি।' };
    }
    if ((input.activationReason ?? '').trim().length < 5) {
      return { success: false, errorBn: 'পর্যালোচনার কারণ অন্তত ৫ অক্ষরে লিখুন।' };
    }
  }

  if (input.contactPhone && !/^01[3-9]\d{8}$/.test(input.contactPhone.trim())) {
    return { success: false, errorBn: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন।' };
  }
  if (
    input.escrowHoldDaysOverride !== undefined &&
    input.escrowHoldDaysOverride !== null &&
    (!Number.isInteger(input.escrowHoldDaysOverride) ||
      input.escrowHoldDaysOverride < 1 ||
      input.escrowHoldDaysOverride > 30)
  ) {
    return { success: false, errorBn: 'এসক্রো হোল্ড ১–৩০ দিনের মধ্যে হতে হবে।' };
  }

  const wasPendingActivation = vendor.status === 'pending_onboarding' && input.status === 'active';
  const before = JSON.stringify(vendor);
  if (input.businessNameBn?.trim()) vendor.businessNameBn = input.businessNameBn.trim();
  if (input.businessNameEn?.trim()) vendor.businessNameEn = input.businessNameEn.trim();
  if (input.ownerNameBn?.trim()) vendor.ownerNameBn = input.ownerNameBn.trim();
  if (input.contactPhone?.trim()) vendor.contactPhone = input.contactPhone.trim();
  if (input.payoutMethodBn?.trim()) vendor.payoutMethodBn = input.payoutMethodBn.trim();
  if (input.payoutAccountNo?.trim()) vendor.payoutAccountNo = input.payoutAccountNo.trim();
  if (input.escrowHoldDaysOverride !== undefined) vendor.escrowHoldDaysOverride = input.escrowHoldDaysOverride;
  if (input.status) vendor.status = input.status;

  writePhase4BStore(p4b);

  auditAdminVendorAction(
    actor,
    'VENDOR_PROFILE_UPDATED_BY_ADMIN',
    vendor.vendorCode,
    `সুপার অ্যাডমিন ${vendor.businessNameBn} (${vendor.vendorCode}) এর প্রোফাইল/শর্তাবলি আপডেট করেছেন।`,
    {
      changed: before !== JSON.stringify(vendor),
      status: vendor.status,
      ...(wasPendingActivation ? { activationReason: input.activationReason!.trim() } : {}),
    }
  );

  return { success: true };
}

export function adminUpdateVendorOnboardingAnswers(
  actor: ActorSecurityContext,
  input: { vendorId: string; answers15: Record<string, string>; replace?: boolean; noteBn?: string }
): { success: boolean; errorBn?: string; updatedKeys?: string[] } {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const p4b = readPhase4BStore();
  const vendor = p4b.vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };
  if (vendor.status === 'closed') {
    return { success: false, errorBn: 'বন্ধ চুক্তির অনবোর্ডিং তথ্য আর সম্পাদনা করা যায় না।' };
  }

  const allowed = new Set(VENDOR_ONBOARDING_15_QUESTIONS.map((q) => q.key));
  const unknown = Object.keys(input.answers15).filter((key) => !allowed.has(key));
  if (unknown.length > 0) {
    return { success: false, errorBn: `অজানা প্রশ্ন কী: ${unknown.join(', ')}` };
  }

  const merged: Record<string, string> = input.replace
    ? {}
    : { ...(vendor.onboardingAnswers15 ?? {}) };
  const updatedKeys: string[] = [];
  for (const question of VENDOR_ONBOARDING_15_QUESTIONS) {
    if (!(question.key in input.answers15)) continue;
    const value = input.answers15[question.key].trim();
    if (value.length < 2) {
      return {
        success: false,
        errorBn: `"${question.questionBn}" এর উত্তর অন্তত ২ অক্ষরের হতে হবে।`,
      };
    }
    merged[question.key] = value;
    updatedKeys.push(question.key);
  }

  vendor.onboardingAnswers15 = merged;
  if (updatedKeys.length > 0) {
    vendor.onboardingApprovedAt = null;
    vendor.onboardingApprovedBy = null;
  }
  writePhase4BStore(p4b);

  const answered = VENDOR_ONBOARDING_15_QUESTIONS.filter(
    (q) => (merged[q.key] ?? '').trim().length >= 2
  ).length;

  auditAdminVendorAction(
    actor,
    'VENDOR_ONBOARDING_ANSWERS_UPDATED_BY_ADMIN',
    vendor.vendorCode,
    `সুপার অ্যাডমিন ${vendor.businessNameBn} (${vendor.vendorCode}) এর অনবোর্ডিং উত্তর সম্পাদনা করেছেন (${answered}/${VENDOR_ONBOARDING_15_QUESTIONS.length} সম্পূর্ণ)।`,
    {
      vendorId: vendor.vendorId,
      updatedKeys,
      replace: Boolean(input.replace),
      answeredCount: answered,
      ...(input.noteBn?.trim() ? { noteBn: input.noteBn.trim() } : {}),
    }
  );

  return { success: true, updatedKeys };
}

export function adminDecideVendorRequest(
  actor: ActorSecurityContext,
  input: { requestId: string; decision: 'approve' | 'reject'; reviewNoteBn?: string }
): { success: boolean; errorBn?: string } {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const request = listVendorRequests().find((item) => item.requestId === input.requestId);
  if (!request) return { success: false, errorBn: 'অনুরোধ পাওয়া যায়নি।' };
  if (request.status !== 'pending_review') {
    return { success: false, errorBn: 'এই অনুরোধ ইতিমধ্যে নিষ্পত্তি হয়েছে।' };
  }
  if (input.decision === 'reject' && (input.reviewNoteBn ?? '').trim().length < 3) {
    return { success: false, errorBn: 'প্রত্যাখ্যানের কারণ লিখুন।' };
  }

  if (input.decision === 'approve') {
    const p4b = readPhase4BStore();
    const vendor = p4b.vendors.find((item) => item.vendorId === request.vendorId);
    if (!vendor) return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };

    if (request.kind === 'profile_update') {
      const payload = request.payload as Record<string, string | undefined>;
      if (payload.businessNameBn) vendor.businessNameBn = payload.businessNameBn;
      if (payload.businessNameEn) vendor.businessNameEn = payload.businessNameEn;
      if (payload.ownerNameBn) vendor.ownerNameBn = payload.ownerNameBn;
      if (payload.contactPhone) vendor.contactPhone = payload.contactPhone;
      if (payload.payoutMethodBn) vendor.payoutMethodBn = payload.payoutMethodBn;
      if (payload.payoutAccountNo) vendor.payoutAccountNo = payload.payoutAccountNo;
      writePhase4BStore(p4b);
    } else {
      const answers = (request.payload as { answers15?: Record<string, string> }).answers15 ?? {};
      const missing = VENDOR_ONBOARDING_15_QUESTIONS.filter(
        (question) => (answers[question.key] ?? '').trim().length < 2
      );
      if (missing.length > 0) return { success: false, errorBn: '১৫-প্রশ্নের সব উত্তর সম্পূর্ণ নয়।' };
      vendor.onboardingAnswers15 = { ...vendor.onboardingAnswers15, ...answers };
      writePhase4BStore(p4b);
    }
  }

  const nextStatus: 'approved' | 'rejected' = input.decision === 'approve' ? 'approved' : 'rejected';
  updateVendorRequest(request.requestId, {
    status: nextStatus,
    reviewedByUsername: actor.username,
    reviewedAt: new Date().toISOString(),
    reviewNoteBn: input.reviewNoteBn?.trim() || null,
  });

  auditAdminVendorAction(
    actor,
    `VENDOR_REQUEST_${nextStatus.toUpperCase()}`,
    request.vendorCode,
    `${request.vendorNameBn} (${request.vendorCode}) এর ${request.kind === 'profile_update' ? 'প্রোফাইল' : 'অনবোর্ডিং'} অনুরোধ ${nextStatus === 'approved' ? 'অনুমোদিত' : 'প্রত্যাখ্যাত'} হয়েছে।`,
    { requestId: request.requestId }
  );

  return { success: true };
}

export function adminCreateVendor(
  actor: ActorSecurityContext,
  input: {
    businessNameBn: string;
    businessNameEn?: string;
    ownerNameBn: string;
    contactPhone: string;
    escrowHoldDaysOverride: number;
    payoutMethodBn: string;
    payoutAccountNo: string;
    status?: VendorStatus;
    answers15?: Record<string, string>;
  }
): { success: boolean; errorBn?: string; vendorCode?: string; vendorId?: string } {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  if (!/^01[3-9]\d{8}$/.test(input.contactPhone.trim())) {
    return { success: false, errorBn: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন।' };
  }

  const answers15: Record<string, string> = {};
  const allowed = new Set(VENDOR_ONBOARDING_15_QUESTIONS.map((q) => q.key));
  for (const [key, raw] of Object.entries(input.answers15 ?? {})) {
    if (!allowed.has(key)) return { success: false, errorBn: `অজানা প্রশ্ন কী: ${key}` };
    const value = String(raw ?? '').trim();
    if (value.length >= 2) answers15[key] = value.slice(0, 1000);
  }
  const missing = VENDOR_ONBOARDING_15_QUESTIONS.filter((q) => !answers15[q.key]);
  if (missing.length > 0) {
    return {
      success: false,
      errorBn: `অনবোর্ডিং অসম্পূর্ণ: "${missing[0].questionBn}" সহ ${missing.length}টি উত্তরের প্রয়োজন।`,
    };
  }

  const result = submitVendorOnboarding15Q(
    actor,
    {
      businessNameBn: input.businessNameBn,
      businessNameEn: input.businessNameEn,
      ownerNameBn: input.ownerNameBn,
      contactPhone: input.contactPhone,
      escrowHoldDaysOverride: input.escrowHoldDaysOverride,
      payoutMethodBn: input.payoutMethodBn,
      payoutAccountNo: input.payoutAccountNo,
      answers15,
    },
    { draft: true }
  );

  if (!result.success || !result.vendor) {
    return { success: false, errorBn: result.errorBn ?? 'ভেন্ডর তৈরি করা যায়নি।' };
  }

  return { success: true, vendorCode: result.vendor.vendorCode, vendorId: result.vendor.vendorId };
}

// ============================================================================
// BULK CSV & JSON EXPORT / IMPORT (PROFILES, PAYOUTS, LEDGER)
// ============================================================================

export function adminExportVendorBulk(
  actor: ActorSecurityContext,
  input: { dataset: AdminVendorBulkDataset; format: AdminVendorBulkFormat }
): {
  success: boolean;
  errorBn?: string;
  filename?: string;
  contentType?: string;
  body?: string;
} {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const p4b = readPhase4BStore();
  const snapshot = getAdminVendorControlSnapshot();
  const stamp = new Date().toISOString().slice(0, 10);

  if (input.dataset === 'profiles') {
    const records = snapshot.vendors.map((v) => ({
      vendorCode: v.vendorCode,
      businessNameBn: v.businessNameBn,
      businessNameEn: v.businessNameEn,
      ownerNameBn: v.ownerNameBn,
      contactPhone: v.contactPhone,
      status: v.status,
      escrowHoldDaysOverride: v.escrowHoldDaysOverride ?? snapshot.globalRules.globalEscrowHoldDays,
      payoutMethodBn: v.payoutMethodBn,
      payoutAccountMasked: maskPayoutAccount(v.payoutAccountNo),
      totalEarnedPoisha: v.totalEarnedPoisha,
      totalPaidPoisha: v.totalPaidPoisha,
      totalOwedPoisha: v.totalOwedPoisha,
      withdrawablePoisha: v.balance.withdrawablePoisha,
      createdAt: v.createdAt,
    }));

    if (input.format === 'json') {
      return {
        success: true,
        filename: `vendor-profiles-${stamp}.json`,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(
          { dataset: 'profiles', exportedAt: new Date().toISOString(), count: records.length, records },
          null,
          2
        ),
      };
    }

    const csv = buildCsvDocument(
      [
        'vendorCode',
        'businessNameBn',
        'businessNameEn',
        'ownerNameBn',
        'contactPhone',
        'status',
        'escrowHoldDaysOverride',
        'payoutMethodBn',
        'payoutAccountMasked',
        'totalEarnedPoisha',
        'totalPaidPoisha',
        'totalOwedPoisha',
        'withdrawablePoisha',
        'createdAt',
      ],
      records.map((r) => [
        r.vendorCode,
        r.businessNameBn,
        r.businessNameEn,
        r.ownerNameBn,
        r.contactPhone,
        r.status,
        r.escrowHoldDaysOverride,
        r.payoutMethodBn,
        r.payoutAccountMasked,
        r.totalEarnedPoisha,
        r.totalPaidPoisha,
        r.totalOwedPoisha,
        r.withdrawablePoisha,
        r.createdAt,
      ])
    );
    return {
      success: true,
      filename: `vendor-profiles-${stamp}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: csv,
    };
  }

  if (input.dataset === 'payouts') {
    const records = p4b.payoutRequests.map((p) => ({
      payoutId: p.payoutId,
      vendorCode: p.vendorCode,
      vendorNameBn: p.vendorNameBn,
      status: p.status,
      requestedAmountPoisha: p.requestedAmountPoisha,
      feePoisha: p.feePoisha ?? 0,
      netPaidPoisha: p.netPaidPoisha ?? Math.max(0, p.requestedAmountPoisha - (p.feePoisha ?? 0)),
      payoutMethodBn: p.payoutMethodBn,
      payoutAccountMasked: maskPayoutAccount(p.payoutAccountNo),
      paymentTrxId: p.paymentTrxId ?? '',
      entryType: p.entryType ?? 'vendor_request',
      requestedAt: p.requestedAt,
      resolvedAt: p.resolvedAt ?? '',
    }));

    if (input.format === 'json') {
      return {
        success: true,
        filename: `vendor-payouts-${stamp}.json`,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(
          { dataset: 'payouts', exportedAt: new Date().toISOString(), count: records.length, records },
          null,
          2
        ),
      };
    }

    const csv = buildCsvDocument(
      [
        'payoutId',
        'vendorCode',
        'vendorNameBn',
        'status',
        'requestedAmountPoisha',
        'feePoisha',
        'netPaidPoisha',
        'payoutMethodBn',
        'payoutAccountMasked',
        'paymentTrxId',
        'entryType',
        'requestedAt',
        'resolvedAt',
      ],
      records.map((r) => [
        r.payoutId,
        r.vendorCode,
        r.vendorNameBn,
        r.status,
        r.requestedAmountPoisha,
        r.feePoisha,
        r.netPaidPoisha,
        r.payoutMethodBn,
        r.payoutAccountMasked,
        r.paymentTrxId,
        r.entryType,
        r.requestedAt,
        r.resolvedAt,
      ])
    );
    return {
      success: true,
      filename: `vendor-payouts-${stamp}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: csv,
    };
  }

  // ledger
  const records = p4b.vendorLedger.map((e) => ({
    id: e.id,
    vendorCode: e.vendorCode,
    orderNo: e.orderNo ?? '',
    entryType: e.entryType,
    escrowBucket: e.escrowBucket,
    amountPoisha: e.amountPoisha,
    referenceNo: e.referenceNo ?? '',
    paymentMethodBn: e.paymentMethodBn ?? '',
    descriptionBn: e.descriptionBn,
    createdAt: e.createdAt,
    maturesAt: e.maturesAt ?? '',
  }));

  if (input.format === 'json') {
    return {
      success: true,
      filename: `vendor-ledger-${stamp}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(
        { dataset: 'ledger', exportedAt: new Date().toISOString(), count: records.length, records },
        null,
        2
      ),
    };
  }

  const csv = buildCsvDocument(
    [
      'id',
      'vendorCode',
      'orderNo',
      'entryType',
      'escrowBucket',
      'amountPoisha',
      'referenceNo',
      'paymentMethodBn',
      'descriptionBn',
      'createdAt',
      'maturesAt',
    ],
    records.map((r) => [
      r.id,
      r.vendorCode,
      r.orderNo,
      r.entryType,
      r.escrowBucket,
      r.amountPoisha,
      r.referenceNo,
      r.paymentMethodBn,
      r.descriptionBn,
      r.createdAt,
      r.maturesAt,
    ])
  );
  return {
    success: true,
    filename: `vendor-ledger-${stamp}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: csv,
  };
}

function parseRawImportRecords(
  format: AdminVendorBulkFormat,
  content: string
): { ok: true; objects: Array<Record<string, unknown>> } | { ok: false; errorBn: string } {
  const trimmed = content.trim();
  if (!trimmed) {
    return { ok: false, errorBn: 'ইমপোর্ট করার জন্য ফাইল বা টেক্সট খালি রাখা যাবে না।' };
  }

  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, errorBn: 'JSON ফরম্যাট সঠিক নয়।' };
    }
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { records?: unknown }).records)
      ? (parsed as { records: unknown[] }).records
      : null;
    if (!list || list.length === 0) {
      return { ok: false, errorBn: 'JSON-এ অন্তত ১টি রেকর্ড (array বা { records: [...] }) থাকতে হবে।' };
    }
    if (list.length > 500) {
      return { ok: false, errorBn: 'একসাথে সর্বোচ্চ ৫০০টি সারি ইমপোর্ট করা যাবে।' };
    }
    const objects = list.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
    if (objects.length !== list.length) {
      return { ok: false, errorBn: 'প্রতিটি JSON রেকর্ড একটি অবজেক্ট হতে হবে।' };
    }
    return { ok: true, objects };
  }

  try {
    const matrix = parseBulkCsvRows(trimmed, 500);
    if (matrix.length < 2) {
      return { ok: false, errorBn: 'CSV ফাইলে হেডার ছাড়াও অন্তত ১টি ডাটা সারি থাকতে হবে।' };
    }
    const headers = matrix[0].map((h) => h.trim());
    const objects = matrix.slice(1).map((cells) => {
      const obj: Record<string, unknown> = {};
      headers.forEach((key, idx) => {
        if (key) obj[key] = cells[idx] ?? '';
      });
      return obj;
    });
    return { ok: true, objects };
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'CSV_TOO_LARGE') return { ok: false, errorBn: 'CSV ফাইল ৫১২ কেবির বেশি হতে পারবে না।' };
    if (code === 'CSV_ROW_LIMIT') return { ok: false, errorBn: 'CSV-এ সর্বোচ্চ ৫০০টি সারি অনুমোদিত।' };
    return { ok: false, errorBn: 'CSV কোটেশন বা কাঠামো সঠিক নয়।' };
  }
}

function strField(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return '';
}

function intField(obj: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const val = obj[key];
    if (val === undefined || val === null || val === '') continue;
    const num = typeof val === 'number' ? val : Number(String(val).trim());
    if (Number.isSafeInteger(num)) return num;
  }
  return null;
}

function boolField(obj: Record<string, unknown>, ...keys: string[]): boolean {
  for (const key of keys) {
    const val = obj[key];
    if (val === true || val === 'true' || val === '1' || val === 1) return true;
  }
  return false;
}

export function adminBulkImportVendorData(
  actor: ActorSecurityContext,
  input: {
    dataset: AdminVendorBulkDataset;
    format: AdminVendorBulkFormat;
    content: string;
    dryRun: boolean;
  }
): AdminVendorBulkImportResult {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) {
    return {
      success: false,
      errorBn: guard.errorBn,
      dataset: input.dataset,
      format: input.format,
      dryRun: input.dryRun,
      totalRows: 0,
      validCount: 0,
      duplicateSkippedCount: 0,
      errorCount: 0,
      committedCount: 0,
      rows: [],
    };
  }

  const parsed = parseRawImportRecords(input.format, input.content);
  if (!parsed.ok) {
    return {
      success: false,
      errorBn: parsed.errorBn,
      dataset: input.dataset,
      format: input.format,
      dryRun: input.dryRun,
      totalRows: 0,
      validCount: 0,
      duplicateSkippedCount: 0,
      errorCount: 0,
      committedCount: 0,
      rows: [],
    };
  }

  const p4b = readPhase4BStore();
  const erp = readErpState();
  const reports: AdminVendorBulkRowReport[] = [];
  let committedCount = 0;

  if (input.dataset === 'profiles') {
    const existingCodes = new Set(p4b.vendors.map((v) => v.vendorCode.toUpperCase()));
    const existingPhones = new Set(p4b.vendors.map((v) => v.contactPhone.trim()));
    const seenCodes = new Set<string>();
    const seenPhones = new Set<string>();
    const toInsert: VendorProfileRecord[] = [];

    let nextSeq = p4b.vendors.length + 1;
    const allocateCode = (preferred?: string): string => {
      if (preferred && !existingCodes.has(preferred) && !seenCodes.has(preferred)) {
        return preferred;
      }
      while (
        existingCodes.has(`VND-${String(nextSeq).padStart(3, '0')}`) ||
        seenCodes.has(`VND-${String(nextSeq).padStart(3, '0')}`)
      ) {
        nextSeq++;
      }
      return `VND-${String(nextSeq).padStart(3, '0')}`;
    };

    parsed.objects.forEach((raw, idx) => {
      const rowNumber = idx + 1;
      const vendorCodeRaw = strField(raw, 'vendorCode', 'vendor_code').toUpperCase();
      const businessNameBn = strField(raw, 'businessNameBn', 'business_name_bn');
      const businessNameEn = strField(raw, 'businessNameEn', 'business_name_en') || businessNameBn;
      const ownerNameBn = strField(raw, 'ownerNameBn', 'owner_name_bn');
      const contactPhone = strField(raw, 'contactPhone', 'contact_phone');
      const payoutMethodBn = strField(raw, 'payoutMethodBn', 'payout_method_bn');
      const payoutAccountNo = strField(raw, 'payoutAccountNo', 'payout_account_no');
      const escrowHoldDaysOverride =
        intField(raw, 'escrowHoldDaysOverride', 'escrow_hold_days_override') ??
        erp.siteSettings.globalEscrowHoldDays;
      const identifier = vendorCodeRaw || businessNameBn || contactPhone || `Row #${rowNumber}`;

      if (
        (vendorCodeRaw && existingCodes.has(vendorCodeRaw)) ||
        (vendorCodeRaw && seenCodes.has(vendorCodeRaw)) ||
        (contactPhone && (existingPhones.has(contactPhone) || seenPhones.has(contactPhone)))
      ) {
        reports.push({
          rowNumber,
          identifier,
          status: 'duplicate_skipped',
          summaryBn: 'একই ভেন্ডর কোড বা ফোন নম্বর ইতিমধ্যে রয়েছে — স্কিপ করা হয়েছে।',
          summaryEn: 'Duplicate vendorCode or contactPhone — skipped safely.',
        });
        return;
      }

      if (businessNameBn.length < 2 || ownerNameBn.length < 2) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'ব্যবসার নাম ও মালিকের নাম অন্তত ২ অক্ষরের হতে হবে।',
          summaryEn: 'businessNameBn and ownerNameBn must be at least 2 characters.',
        });
        return;
      }
      if (!/^01[3-9]\d{8}$/.test(contactPhone)) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX)।',
          summaryEn: 'Invalid BD mobile number.',
        });
        return;
      }
      if (payoutMethodBn.length < 2 || payoutAccountNo.length < 4) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'পেআউট মাধ্যম ও অ্যাকাউন্ট নম্বর আবশ্যক।',
          summaryEn: 'payoutMethodBn and payoutAccountNo are required.',
        });
        return;
      }
      if (escrowHoldDaysOverride < 1 || escrowHoldDaysOverride > 30) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'এসক্রো হোল্ড ১–৩০ দিনের মধ্যে হতে হবে।',
          summaryEn: 'escrowHoldDaysOverride must be between 1 and 30.',
        });
        return;
      }

      const assignedCode = allocateCode(vendorCodeRaw || undefined);
      seenCodes.add(assignedCode);
      seenPhones.add(contactPhone);

      const rawAnswers =
        typeof raw.answers15 === 'object' && raw.answers15 !== null
          ? (raw.answers15 as Record<string, string>)
          : {};
      const cleanedAnswers: Record<string, string> = {};
      for (const q of VENDOR_ONBOARDING_15_QUESTIONS) {
        const val = typeof rawAnswers[q.key] === 'string' ? rawAnswers[q.key].trim() : '';
        if (val.length >= 2) cleanedAnswers[q.key] = val.slice(0, 1000);
      }

      toInsert.push({
        vendorId: `vnd-${crypto.randomUUID()}`,
        vendorCode: assignedCode,
        businessNameBn,
        businessNameEn,
        ownerNameBn,
        contactPhone,
        escrowHoldDaysOverride,
        payoutMethodBn,
        payoutAccountNo,
        status: 'pending_onboarding',
        onboardingAnswers15: cleanedAnswers,
        createdAt: new Date().toISOString(),
      });

      reports.push({
        rowNumber,
        identifier: assignedCode,
        status: 'valid',
        summaryBn: `${businessNameBn} (${assignedCode}) — pending_onboarding হিসেবে যুক্ত হবে।`,
        summaryEn: `${businessNameBn} (${assignedCode}) ready to import as pending_onboarding.`,
      });
    });

    const validCount = reports.filter((r) => r.status === 'valid').length;
    const duplicateSkippedCount = reports.filter((r) => r.status === 'duplicate_skipped').length;
    const errorCount = reports.filter((r) => r.status === 'error').length;

    if (!input.dryRun && errorCount === 0 && toInsert.length > 0) {
      const latestP4b = readPhase4BStore();
      latestP4b.vendors.push(...toInsert);
      writePhase4BStore(latestP4b);
      committedCount = toInsert.length;

      auditAdminVendorAction(
        actor,
        'VENDOR_BULK_PROFILES_IMPORTED',
        `bulk-profiles-${Date.now()}`,
        `বাল্ক ${input.format.toUpperCase()} ইমপোর্টে ${committedCount}টি নতুন ভেন্ডর প্রোফাইল যুক্ত হয়েছে।`,
        { committedCount, duplicateSkippedCount }
      );
    }

    return {
      success: input.dryRun ? true : errorCount === 0,
      errorBn:
        !input.dryRun && errorCount > 0
          ? `${errorCount}টি সারিতে ত্রুটি থাকায় কোনো প্রোফাইল সেভ হয়নি।`
          : undefined,
      dataset: input.dataset,
      format: input.format,
      dryRun: input.dryRun,
      totalRows: parsed.objects.length,
      validCount,
      duplicateSkippedCount,
      errorCount,
      committedCount,
      rows: reports,
    };
  }

  const vendorByCode = new Map(p4b.vendors.map((v) => [v.vendorCode.toUpperCase(), v]));

  if (input.dataset === 'payouts') {
    // Reserve each valid row's funds during preflight, before writing any payout.
    // Checking each row against the same initial ledger balance can report two
    // individually affordable rows as valid, then silently commit only the first.
    const remainingByVendor = new Map<string, number>();
    const existingPayoutIds = new Set(p4b.payoutRequests.map((p) => p.payoutId.toUpperCase()));
    // Global cross-vendor paid paymentTrxId deduplication (REG-004).
    const existingTrxKeys = new Set(
      p4b.payoutRequests
        .filter((p) => p.status === 'paid' && p.paymentTrxId)
        .map((p) => (p.paymentTrxId ?? '').trim().toUpperCase())
    );
    const seenIds = new Set<string>();
    const seenTrx = new Set<string>();
    const toCommit: Array<{
      vendorId: string;
      requestedAmountPoisha: Poisha;
      feePoisha: Poisha;
      payoutMethodBn: string;
      payoutAccountNo: string;
      senderAccountNo?: string | null;
      paymentTrxId: string;
      noteBn?: string | null;
      paidAt?: string;
      creditAndSettleIfInsufficient: boolean;
    }> = [];

    parsed.objects.forEach((raw, idx) => {
      const rowNumber = idx + 1;
      const vendorCode = strField(raw, 'vendorCode', 'vendor_code').toUpperCase();
      const payoutId = strField(raw, 'payoutId', 'payout_id').toUpperCase();
      const paymentTrxId = strField(raw, 'paymentTrxId', 'payment_trx_id', 'trxId');
      const requestedPoishaDirect = intField(raw, 'requestedAmountPoisha', 'requested_amount_poisha');
      const requestedBdtRaw = strField(raw, 'requestedAmountBdt', 'requested_amount_bdt');
      let requestedAmountPoisha = 0;
      let bdtParseInvalid = false;
      if (requestedPoishaDirect !== null) {
        requestedAmountPoisha = requestedPoishaDirect;
      } else if (requestedBdtRaw) {
        try {
          requestedAmountPoisha = parseTakaStringToPoisha(requestedBdtRaw);
        } catch {
          bdtParseInvalid = true;
        }
      }
      const feePoisha = intField(raw, 'feePoisha', 'fee_poisha') ?? 0;
      const creditAuto = boolField(raw, 'creditAndSettleIfInsufficient', 'autoCredit');
      const vendor = vendorByCode.get(vendorCode);
      const trxKey = paymentTrxId ? paymentTrxId.trim().toUpperCase() : '';
      const identifier = payoutId || paymentTrxId || vendorCode || `Row #${rowNumber}`;

      if (bdtParseInvalid) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'requestedAmountBdt অবশ্যই সঠিক দশমিক টাকায় (সর্বোচ্চ ২ দশমিক ঘর) হতে হবে।',
          summaryEn: 'requestedAmountBdt must be a valid Taka decimal string (max 2 decimals).',
        });
        return;
      }

      if (
        (payoutId && (existingPayoutIds.has(payoutId) || seenIds.has(payoutId))) ||
        (trxKey && (existingTrxKeys.has(trxKey) || seenTrx.has(trxKey)))
      ) {
        reports.push({
          rowNumber,
          identifier,
          status: 'duplicate_skipped',
          summaryBn: 'একই পেআউট আইডি বা TrxID ইতিমধ্যে পরিশোধিত — স্কিপ করা হয়েছে।',
          summaryEn: 'Duplicate payoutId or paymentTrxId — skipped safely.',
        });
        return;
      }

      if (!vendor) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: `ভেন্ডর কোড "${vendorCode || '?'}" পাওয়া যায়নি।`,
          summaryEn: `Vendor code "${vendorCode}" not found.`,
        });
        return;
      }
      if (!Number.isSafeInteger(requestedAmountPoisha) || requestedAmountPoisha <= 0) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'requestedAmountPoisha অবশ্যই ০-এর বেশি পূর্ণসংখ্যা পয়সায় হতে হবে।',
          summaryEn: 'requestedAmountPoisha must be a positive integer.',
        });
        return;
      }
      if (feePoisha < 0 || feePoisha >= requestedAmountPoisha) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'feePoisha ০ থেকে requestedAmountPoisha-এর মধ্যে হতে হবে।',
          summaryEn: 'feePoisha must be between zero and requestedAmountPoisha.',
        });
        return;
      }
      if (paymentTrxId.length < 3) {
        reports.push({
          rowNumber,
          identifier,
          status: 'error',
          summaryBn: 'কমপক্ষে ৩ অক্ষরের paymentTrxId দিন।',
          summaryEn: 'paymentTrxId must be at least 3 characters.',
        });
        return;
      }

      let remaining = remainingByVendor.get(vendor.vendorId);
      if (remaining === undefined) {
        const entries = p4b.vendorLedger.filter((e) => e.vendorId === vendor.vendorId);
        remaining = computeVendorEscrowBalance(vendor.vendorId, entries).withdrawablePoisha;
      }
      if (!creditAuto) {
        if (requestedAmountPoisha > remaining) {
          reports.push({
            rowNumber,
            identifier,
            status: 'error',
            summaryBn: `উত্তোলনযোগ্য ব্যালেন্স (৳${remaining / 100}) পর্যাপ্ত নয়।`,
            summaryEn: 'Insufficient withdrawable balance (set creditAndSettleIfInsufficient=true to auto-credit).',
          });
          return;
        }
      }
      remainingByVendor.set(vendor.vendorId, Math.max(0, remaining - requestedAmountPoisha));

      if (payoutId) seenIds.add(payoutId);
      if (trxKey) seenTrx.add(trxKey);

      toCommit.push({
        vendorId: vendor.vendorId,
        requestedAmountPoisha,
        feePoisha,
        payoutMethodBn: strField(raw, 'payoutMethodBn', 'payout_method_bn') || vendor.payoutMethodBn,
        payoutAccountNo: strField(raw, 'payoutAccountNo', 'payout_account_no') || vendor.payoutAccountNo,
        senderAccountNo: strField(raw, 'senderAccountNo', 'sender_account_no') || null,
        paymentTrxId,
        noteBn: strField(raw, 'noteBn', 'note_bn') || `বাল্ক ${input.format.toUpperCase()} পেআউট`,
        paidAt: strField(raw, 'paidAt', 'paid_at') || undefined,
        creditAndSettleIfInsufficient: creditAuto,
      });

      reports.push({
        rowNumber,
        identifier: `${vendorCode} · ${paymentTrxId}`,
        status: 'valid',
        summaryBn: `${vendor.businessNameBn} — ৳${requestedAmountPoisha / 100} সরাসরি পরিশোধ হবে।`,
        summaryEn: `${vendor.businessNameBn} — ৳${requestedAmountPoisha / 100} direct payout ready.`,
      });
    });

    const validCount = reports.filter((r) => r.status === 'valid').length;
    const duplicateSkippedCount = reports.filter((r) => r.status === 'duplicate_skipped').length;
    const errorCount = reports.filter((r) => r.status === 'error').length;

    if (!input.dryRun && errorCount === 0 && toCommit.length > 0) {
      for (const item of toCommit) {
        const res = adminDirectVendorSettlement(actor, item);
        if (!res.success) {
          // A concurrent or otherwise unexpected settlement failure must fail the
          // whole runtime transaction, never report success with a partial batch.
          return {
            success: false,
            errorBn: res.errorBn ?? 'বাল্ক পেআউট সম্পন্ন হয়নি; কোনো পেআউট সেভ হয়নি।',
            dataset: input.dataset,
            format: input.format,
            dryRun: false,
            totalRows: parsed.objects.length,
            validCount,
            duplicateSkippedCount,
            errorCount: errorCount + 1,
            committedCount: 0,
            rows: reports,
          };
        }
        committedCount += 1;
      }
      auditAdminVendorAction(
        actor,
        'VENDOR_BULK_PAYOUTS_IMPORTED',
        `bulk-payouts-${Date.now()}`,
        `বাল্ক ${input.format.toUpperCase()} ইমপোর্টে ${committedCount}টি পেআউট রেকর্ড সম্পন্ন হয়েছে।`,
        { committedCount, duplicateSkippedCount }
      );
    }

    return {
      success: input.dryRun ? true : errorCount === 0,
      errorBn:
        !input.dryRun && errorCount > 0
          ? `${errorCount}টি সারিতে ত্রুটি থাকায় কোনো পেআউট সেভ হয়নি।`
          : undefined,
      dataset: input.dataset,
      format: input.format,
      dryRun: input.dryRun,
      totalRows: parsed.objects.length,
      validCount,
      duplicateSkippedCount,
      errorCount,
      committedCount,
      rows: reports,
    };
  }

  // dataset === 'ledger'
  const existingLedgerRefs = new Set(
    p4b.vendorLedger
      .filter((e) => e.referenceNo)
      .map((e) => `${e.vendorCode.toUpperCase()}::${(e.referenceNo ?? '').trim().toUpperCase()}`)
  );
  const orderNosUpper = new Set(erp.orders.map((o) => o.orderNo.toUpperCase()));
  const seenRefs = new Set<string>();
  const toCommitLedger: Array<{
    vendorId: string;
    orderNo: string | null;
    escrowBucket: EscrowBucket;
    direction: 'credit' | 'debit';
    amountPoisha: Poisha;
    descriptionBn: string;
    referenceNo: string | null;
    paymentMethodBn: string | null;
    noteBn: string | null;
    eventTimestamp?: string;
  }> = [];

  parsed.objects.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const vendorCode = strField(raw, 'vendorCode', 'vendor_code').toUpperCase();
    const referenceNo = strField(raw, 'referenceNo', 'reference_no', 'id');
    const escrowBucketRaw = strField(raw, 'escrowBucket', 'escrow_bucket') || 'available';
    const directionRaw = strField(raw, 'direction') || 'credit';
    const amountDirect = intField(raw, 'amountPoisha', 'amount_poisha');
    const amountBdt = strField(raw, 'amountBdt', 'amount_bdt');
    let signedOrAbsAmount = 0;
    let bdtParseInvalid = false;
    if (amountDirect !== null) {
      signedOrAbsAmount = amountDirect;
    } else if (amountBdt) {
      try {
        signedOrAbsAmount = parseTakaStringToPoisha(amountBdt);
      } catch {
        bdtParseInvalid = true;
      }
    }
    const direction: 'credit' | 'debit' =
      directionRaw === 'debit' || signedOrAbsAmount < 0 ? 'debit' : 'credit';
    const amountPoisha = Math.abs(signedOrAbsAmount);
    const descriptionBn = strField(raw, 'descriptionBn', 'description_bn');
    const orderNo = strField(raw, 'orderNo', 'order_no') || null;
    const vendor = vendorByCode.get(vendorCode);
    const refKey = vendorCode && referenceNo ? `${vendorCode}::${referenceNo.toUpperCase()}` : '';
    const identifier = referenceNo || vendorCode || `Row #${rowNumber}`;

    if (bdtParseInvalid) {
      reports.push({
        rowNumber,
        identifier,
        status: 'error',
        summaryBn: 'amountBdt অবশ্যই সঠিক দশমিক টাকায় (সর্বোচ্চ ২ দশমিক ঘর) হতে হবে।',
        summaryEn: 'amountBdt must be a valid Taka decimal string (max 2 decimals).',
      });
      return;
    }

    if (refKey && (existingLedgerRefs.has(refKey) || seenRefs.has(refKey))) {
      reports.push({
        rowNumber,
        identifier,
        status: 'duplicate_skipped',
        summaryBn: 'একই referenceNo ইতিমধ্যে লেজারে আছে — ডুপ্লিকেট স্কিপ করা হয়েছে।',
        summaryEn: 'Duplicate referenceNo in ledger — skipped safely.',
      });
      return;
    }

    if (!vendor) {
      reports.push({
        rowNumber,
        identifier,
        status: 'error',
        summaryBn: `ভেন্ডর কোড "${vendorCode || '?'}" পাওয়া যায়নি।`,
        summaryEn: `Vendor code "${vendorCode}" not found.`,
      });
      return;
    }
    if (!['pending', 'locked', 'available'].includes(escrowBucketRaw)) {
      reports.push({
        rowNumber,
        identifier,
        status: 'error',
        summaryBn: 'escrowBucket অবশ্যই pending, locked অথবা available হতে হবে।',
        summaryEn: 'escrowBucket must be pending, locked, or available.',
      });
      return;
    }
    if (!Number.isSafeInteger(amountPoisha) || amountPoisha <= 0) {
      reports.push({
        rowNumber,
        identifier,
        status: 'error',
        summaryBn: 'amountPoisha অবশ্যই ০-এর বেশি পূর্ণসংখ্যা পয়সায় হতে হবে।',
        summaryEn: 'amountPoisha must be a positive integer.',
      });
      return;
    }
    if (descriptionBn.length < 3) {
      reports.push({
        rowNumber,
        identifier,
        status: 'error',
        summaryBn: 'বিবরণ (descriptionBn) কমপক্ষে ৩ অক্ষরের হতে হবে।',
        summaryEn: 'descriptionBn must be at least 3 characters.',
      });
      return;
    }
    if (orderNo && !orderNosUpper.has(orderNo.toUpperCase())) {
      reports.push({
        rowNumber,
        identifier,
        status: 'error',
        summaryBn: `অর্ডার "${orderNo}" পাওয়া যায়নি।`,
        summaryEn: `Order "${orderNo}" not found.`,
      });
      return;
    }

    if (refKey) seenRefs.add(refKey);
    toCommitLedger.push({
      vendorId: vendor.vendorId,
      orderNo,
      escrowBucket: escrowBucketRaw as EscrowBucket,
      direction,
      amountPoisha,
      descriptionBn,
      referenceNo: referenceNo || null,
      paymentMethodBn: strField(raw, 'paymentMethodBn', 'payment_method_bn') || null,
      noteBn: strField(raw, 'noteBn', 'note_bn') || null,
      eventTimestamp: strField(raw, 'eventTimestamp', 'createdAt') || undefined,
    });

    reports.push({
      rowNumber,
      identifier: `${vendorCode} · ${referenceNo || escrowBucketRaw}`,
      status: 'valid',
      summaryBn: `${vendor.businessNameBn} · ${escrowBucketRaw} (${direction === 'debit' ? '−' : '+'}৳${amountPoisha / 100})`,
      summaryEn: `${vendor.businessNameBn} · ${escrowBucketRaw} ${direction} ৳${amountPoisha / 100}`,
    });
  });

  const validCount = reports.filter((r) => r.status === 'valid').length;
  const duplicateSkippedCount = reports.filter((r) => r.status === 'duplicate_skipped').length;
  const errorCount = reports.filter((r) => r.status === 'error').length;

  if (!input.dryRun && errorCount === 0 && toCommitLedger.length > 0) {
    for (const item of toCommitLedger) {
      const res = recordManualVendorLedgerEntry(actor, item);
      if (!res.success) {
        return {
          success: false,
          errorBn: res.errorBn ?? 'বাল্ক লেজার এন্ট্রি সংরক্ষণে ত্রুটি — সম্পূর্ণ ব্যাচ বাতিল হয়েছে।',
          dataset: input.dataset,
          format: input.format,
          dryRun: input.dryRun,
          totalRows: parsed.objects.length,
          validCount,
          duplicateSkippedCount,
          errorCount: errorCount + 1,
          committedCount: 0,
          rows: reports,
        };
      }
      committedCount += 1;
    }
    auditAdminVendorAction(
      actor,
      'VENDOR_BULK_LEDGER_IMPORTED',
      `bulk-ledger-${Date.now()}`,
      `বাল্ক ${input.format.toUpperCase()} ইমপোর্টে ${committedCount}টি লেজার এন্ট্রি যুক্ত হয়েছে।`,
      { committedCount, duplicateSkippedCount }
    );
  }

  return {
    success: input.dryRun ? true : errorCount === 0,
    errorBn:
      !input.dryRun && errorCount > 0
        ? `${errorCount}টি সারিতে ত্রুটি থাকায় কোনো লেজার এন্ট্রি সেভ হয়নি।`
        : undefined,
    dataset: input.dataset,
    format: input.format,
    dryRun: input.dryRun,
    totalRows: parsed.objects.length,
    validCount,
    duplicateSkippedCount,
    errorCount,
    committedCount,
    rows: reports,
  };
}

// ============================================================================
// VENDOR PROFILE LOGIN & CREDENTIAL MANAGEMENT (SINGLE SOURCE OF TRUTH)
// ============================================================================

export function adminCreateVendorLogin(
  actor: ActorSecurityContext,
  input: {
    vendorId: string;
    username: string;
    email: string;
    phone?: string | null;
    displayNameBn: string;
    displayNameEn?: string;
    initialPassword?: string;
    maxDiscountBp?: number;
  }
): {
  success: boolean;
  errorBn?: string;
  user?: SanitizedAdminUserDTO;
  oneTimeTempPassword?: string;
  passwordSet?: boolean;
} {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const vendor = readPhase4BStore().vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) {
    return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };
  }

  const trimmedInitialPassword = input.initialPassword?.trim() ? input.initialPassword : undefined;
  const result = createAdminUserBySuperAdmin(actor, {
    username: input.username,
    email: input.email,
    phone: input.phone ?? null,
    displayNameBn: input.displayNameBn,
    displayNameEn: input.displayNameEn?.trim() || input.displayNameBn,
    roleSlug: 'vendor',
    vendorId: vendor.vendorId,
    maxDiscountBp: input.maxDiscountBp ?? 0,
    initialPassword: trimmedInitialPassword,
    mustChangePassword: true,
    // 2FA is off by default for vendor logins too; the vendor may opt in from account security.
    require2fa: false,
  });

  if (result.success && result.user) {
    auditAdminVendorAction(
      actor,
      'VENDOR_LOGIN_CREATED_FROM_PROFILE',
      vendor.vendorCode,
      `ভেন্ডর প্রোফাইল থেকে ${vendor.businessNameBn} (${vendor.vendorCode}) এর জন্য লগইন @${result.user.username} তৈরি করা হয়েছে।`,
      { vendorId: vendor.vendorId, targetUserId: result.user.userId, require2fa: false, mustChangePassword: true }
    );
  }

  return result;
}

export function adminUpdateVendorLoginProfile(
  actor: ActorSecurityContext,
  input: {
    vendorId: string;
    targetUserId: string;
    email?: string;
    phone?: string | null;
    displayNameBn?: string;
    displayNameEn?: string;
    isActive?: boolean;
    unlockAccount?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  user?: SanitizedAdminUserDTO;
} {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const vendor = readPhase4BStore().vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) {
    return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };
  }

  const target = readAdminStore().users.find((u) => u.userId === input.targetUserId);
  if (!target || target.roleSlug !== 'vendor' || target.vendorId !== vendor.vendorId) {
    return { success: false, errorBn: 'এই ভেন্ডরের সাথে যুক্ত ভেন্ডর লগইন পাওয়া যায়নি।' };
  }

  const result = updateAdminUserBySuperAdmin(actor, {
    targetUserId: input.targetUserId,
    email: input.email,
    phone: input.phone,
    displayNameBn: input.displayNameBn,
    displayNameEn: input.displayNameEn,
    isActive: input.isActive,
    unlockAccount: input.unlockAccount,
  });

  if (result.success && result.user) {
    auditAdminVendorAction(
      actor,
      'VENDOR_LOGIN_UPDATED_FROM_PROFILE',
      vendor.vendorCode,
      `ভেন্ডর প্রোফাইল থেকে @${result.user.username} এর তথ্য/অবস্থা আপডেট করা হয়েছে।`,
      { vendorId: vendor.vendorId, targetUserId: result.user.userId, isActive: result.user.isActive }
    );
  }

  return result;
}

export function adminSetOrResetVendorSecurity(
  actor: ActorSecurityContext,
  input: {
    vendorId: string;
    targetUserId: string;
    action: 'set_password' | 'reset_password' | 'reset_2fa' | 'unlock_account';
    newPassword?: string;
    adminTotpCode?: string;
    timestampMs?: number;
  }
): {
  success: boolean;
  errorBn?: string;
  oneTimeTempPassword?: string;
  passwordSet?: boolean;
  user?: { userId: string; mustChangePassword: boolean; require2fa: boolean; totpEnrolled: boolean };
} {
  const guard = requireSuperAdmin(actor);
  if (!guard.ok) return { success: false, errorBn: guard.errorBn };

  const vendor = readPhase4BStore().vendors.find((item) => item.vendorId === input.vendorId);
  if (!vendor) {
    return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };
  }

  const target = readAdminStore().users.find((u) => u.userId === input.targetUserId);
  if (!target || target.roleSlug !== 'vendor' || target.vendorId !== vendor.vendorId) {
    return { success: false, errorBn: 'এই ভেন্ডরের সাথে যুক্ত ভেন্ডর লগইন পাওয়া যায়নি।' };
  }

  const result = adminResetUserSecurity(actor, {
    targetUserId: input.targetUserId,
    action: input.action,
    newPassword: input.newPassword,
    mustChangePassword: true,
    adminTotpCode: input.adminTotpCode,
    timestampMs: input.timestampMs,
  });

  if (result.success) {
    auditAdminVendorAction(
      actor,
      'VENDOR_LOGIN_SECURITY_UPDATED_FROM_PROFILE',
      vendor.vendorCode,
      `ভেন্ডর প্রোফাইল থেকে @${target.username} এর সিকিউরিটি (${input.action}) সম্পন্ন হয়েছে।`,
      { vendorId: vendor.vendorId, targetUserId: target.userId, action: input.action }
    );
  }

  return result;
}

