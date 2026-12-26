// src/lib/admin/phase7-service.ts
// Server-Side Admin & Vendor ERP Service (Phase 7 — Module T):
//   1. Self-Service Vendor Consignment Portal:
//      - Consignment Stock Dispatch Lot Queue (LOT-...) -> Warehouse QC Approval -> Auto Stock Increment
//      - Vendor Cost / Retail Price Change Proposals (PRQ-...) -> 3-Tier Poisha Split Recalculation
//   2. Automated Escrow Maturity Promoter & Vendor Commission/Cashout Fee Statement:
//      - Batch promotion of matured Locked Escrow -> Available Balance (EARNING_MATURED)
//      - Per-Vendor Payout Fee Calculator (bKash 185 bp vs Bank 0 bp)
//   3. Margin-Safe Flash-Sale Campaign Engine:
//      - Enforces Golden Consignment Rule: Flash discount NEVER exceeds platformMarginPoisha
//   4. Executive BDT Double-Entry Accounting & VAT/Tax Ledger:
//      - Cash Collected vs Courier Receivable vs Vendor Escrow Liability vs Platform VAT (500 bp on Margin)

import path from 'node:path';
import { readLocalJsonStore, writeLocalJsonStore } from '../db/local-json-store';
import { cryptoRandomInt } from '../security/secure-id';
import type { Poisha } from '../../types/domain';
import {
  checkMakerCheckerSeparation,
  type ActorSecurityContext,
} from '../../types/permissions';
import { readErpState, writeErpState } from '../db/repository';
import { applyBasisPointsHalfUp } from '../money';
import {
  appendImmutableAuditLog,
  readAdminStore,
  verifyAdminActorTotp,
  writeAdminStore,
} from './admin-store';
import {
  isOrderRemittanceFullyReconciled,
  orderLinkedRemittances,
  readPhase4BStore,
  writePhase4BStore,
  type ImmutableVendorLedgerRecord,
} from './phase4b-service';
import { computeFinancialMoneyMapAndPnl, readPhase4CStore } from './phase4c-service';
import { getStorefrontConfig } from '../storefront/storefront-config';
import {
  postCustomerRefundDisbursedJournal,
  postEscrowMaturityReleaseJournal,
  readPhase4GLStore,
} from '../finance/phase4-general-ledger-engine';

// ============================================================================
// 1. INTERFACES & DATA STRUCTURES (PHASE 7 — MODULE T)
// ============================================================================

export type ConsignmentLotStatus =
  | 'pending_qc'
  | 'approved_stocked'
  | 'rejected';

export interface ConsignmentDispatchLotRecord {
  lotId: string;
  lotCode: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  productId: string;
  variantId: string;
  productNameBn: string;
  variantTitleBn: string;
  publicSku: string;
  dispatchedQty: number;
  qcAcceptedQty: number | null;
  qcRejectedQty: number | null;
  unitSupplierCostPoisha: Poisha;
  challanRef: string;
  status: ConsignmentLotStatus;
  noteBn: string;
  qcProofUrl?: string | null;
  dispatchedAt?: string;
  receivedAt?: string | null;
  reviewedByUsername: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export type PriceProposalStatus = 'pending_review' | 'approved' | 'rejected';

export interface VendorPriceProposalRecord {
  proposalId: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  productId: string;
  variantId: string;
  productNameBn: string;
  publicSku: string;
  currentSupplierCostPoisha: Poisha;
  currentSalePricePoisha: Poisha;
  proposedSupplierCostPoisha: Poisha;
  proposedSalePricePoisha: Poisha;
  proposedPlatformMarginPoisha?: Poisha;
  proposedCommissionBp: number;
  projectedPlatformMarginPoisha: Poisha;
  reasonBn: string;
  status: PriceProposalStatus;
  reviewedByUsername: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface FlashSaleCampaignRecord {
  campaignId: string;
  campaignCode: string;
  titleBn: string;
  productId: string;
  variantId: string;
  productNameBn: string;
  publicSku: string;
  regularSalePricePoisha: Poisha;
  supplierPayablePoisha: Poisha;
  regularPlatformMarginPoisha: Poisha;
  flashDiscountPoisha: Poisha;
  flashSalePricePoisha: Poisha;
  remainingPlatformMarginPoisha: Poisha;
  maxUnitsQuota: number;
  soldUnitsCount: number;
  isActive: boolean;
  createdByUsername: string;
  createdAt: string;
}

export interface EscrowMaturityBatchRecord {
  batchId: string;
  promotedEntriesCount: number;
  totalPromotedPoisha: Poisha;
  affectedVendorCodes: string[];
  executedByUsername: string;
  executedAt: string;
  summaryBn: string;
}

export interface ExecutiveAccountingSummaryDTO {
  totalDeliveredGrossRevenuePoisha: Poisha;
  totalCashRemittedAndAdvancePoisha: Poisha;
  totalCourierUnsettledReceivablePoisha: Poisha;
  totalVendorPendingLiabilityPoisha: Poisha;
  totalVendorLockedLiabilityPoisha: Poisha;
  totalVendorAvailableLiabilityPoisha: Poisha;
  totalVendorPayoutHoldLiabilityPoisha: Poisha;
  totalVendorPaidDisbursedPoisha: Poisha;
  grossPlatformCommissionEarnedPoisha: Poisha;
  totalPromoAndFlashSubsidyPoisha: Poisha;
  totalOperatingAndAdExpensesPoisha: Poisha;
  vatOnMarginBps: number; // Configurable via Site Settings (default 500 bp = 5%)
  estimatedVatOnMarginPoisha: Poisha; // Applied on net platform commission margin
  netRetainedPlatformProfitPoisha: Poisha;
  payoutFeeSchedule: Array<{
    methodNameBn: string;
    feeRateBp: number;
    sample10kPayoutGrossPoisha: Poisha;
    sample10kFeeDeductedPoisha: Poisha;
    sample10kNetReceivedPoisha: Poisha;
  }>;
}

export type OfferAllocationPolicy =
  | 'priority_rank'
  | 'lowest_payable_highest_margin'
  | 'highest_stock';

export interface SupplierProductOfferRecord {
  offerId: string;
  productId: string;
  variantId: string;
  publicSku: string;
  productNameBn: string;
  variantTitleBn: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  internalVendorSku: string;
  supplierCostPoisha: Poisha;
  supplierProfitPoisha: Poisha;
  supplierPayablePoisha: Poisha;
  salePricePoisha: Poisha;
  platformMarginPoisha: Poisha;
  stockAvailable: number;
  leadTimeDays: number;
  priorityRank: number;
  isActive: boolean;
  updatedAt: string;
}

export interface VendorFulfillmentGroupRecord {
  groupId: string;
  groupCode: string;
  orderNo: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  allocationPolicyUsed: OfferAllocationPolicy;
  fulfillmentStatus:
    | 'allocated'
    | 'packed'
    | 'shipped'
    | 'delivered'
    | 'returned';
  totalUnits: number;
  groupSaleSubtotalPoisha: Poisha;
  groupSupplierCostPoisha: Poisha;
  groupSupplierProfitPoisha: Poisha;
  groupSupplierPayablePoisha: Poisha;
  groupPlatformMarginPoisha: Poisha;
  lines: Array<{
    variantId: string;
    publicSku: string;
    internalVendorSku: string;
    productNameBn: string;
    variantTitleBn: string;
    quantity: number;
    unitSupplierPayablePoisha: Poisha;
    unitPlatformMarginPoisha: Poisha;
    unitSalePricePoisha: Poisha;
    lineSubtotalPoisha: Poisha;
  }>;
  createdAt: string;
}

export interface LedgerReversalRequestRecord {
  reversalId: string;
  reversalCode: string;
  originalLedgerEntryId: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  orderNo: string | null;
  originalAmountPoisha: Poisha;
  reversalDebitPoisha: Poisha;
  reversalCreditPoisha: Poisha;
  correctedCreditPoisha: Poisha;
  isBalancedDoubleEntry: boolean;
  reasonBn: string;
  status: 'pending_checker_approval' | 'approved_posted' | 'rejected';
  createdByUsername: string;
  approvedByUsername: string | null;
  usedEmergencyOverride: boolean;
  emergencyOverrideReasonBn: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface CustomerRefundExecutionRecord {
  refundId: string;
  refundCode: string;
  orderNo: string;
  customerName: string;
  customerPhone: string;
  refundChannel: 'bkash_manual' | 'bank_transfer';
  refundAmountPoisha: Poisha;
  vendorClawbackPoisha: Poisha;
  platformSubsidyPoisha: Poisha;
  refundTrxId: string | null;
  reasonBn: string;
  status: 'pending_approval' | 'approved_paid' | 'rejected';
  requestedByUsername: string;
  approvedByUsername: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface Phase7PersistedStore {
  consignmentLots: ConsignmentDispatchLotRecord[];
  priceProposals: VendorPriceProposalRecord[];
  flashCampaigns: FlashSaleCampaignRecord[];
  maturityBatches: EscrowMaturityBatchRecord[];
  supplierProductOffers?: SupplierProductOfferRecord[];
  fulfillmentGroups?: VendorFulfillmentGroupRecord[];
  ledgerReversals?: LedgerReversalRequestRecord[];
  customerRefunds?: CustomerRefundExecutionRecord[];
}

export interface Phase7WorkspaceOverviewDTO {
  flashCampaignsEnabled?: boolean;
  consignmentLots: ConsignmentDispatchLotRecord[];
  priceProposals: VendorPriceProposalRecord[];
  flashCampaigns: FlashSaleCampaignRecord[];
  maturityBatches: EscrowMaturityBatchRecord[];
  supplierProductOffers: SupplierProductOfferRecord[];
  fulfillmentGroups: VendorFulfillmentGroupRecord[];
  ledgerReversals: LedgerReversalRequestRecord[];
  customerRefunds: CustomerRefundExecutionRecord[];
  executiveAccounting: ExecutiveAccountingSummaryDTO | null;
}

// ============================================================================
// 2. PERSISTENCE ENGINE (.data/erp-phase7-store.json)
// ============================================================================

const PHASE7_STORE_PATH = path.join(
  process.cwd(),
  '.data',
  'erp-phase7-store.json'
);

function createSeedPhase7Store(): Phase7PersistedStore {
  return {
    consignmentLots: [
      {
        lotId: 'lot-seed-001',
        lotCode: 'LOT-261107-101',
        vendorId: '00000000-0000-4000-8000-000000000901',
        vendorCode: 'VND-001',
        vendorNameBn: 'রূপগঞ্জ উইভার্স কনসাইনমেন্ট হাউজ',
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি (হাতে বোনা)',
        variantTitleBn: 'মেরুন ও গোল্ডেন জরি — ১২ হাত',
        publicSku: 'BG-JAM-201',
        dispatchedQty: 15,
        qcAcceptedQty: null,
        qcRejectedQty: null,
        unitSupplierCostPoisha: 185000,
        challanRef: 'CH-RUP-2026-88',
        status: 'pending_qc',
        noteBn: 'ঈদ ও বিয়ে মৌসুমের নতুন ১৫ পিস হাফ-সিল্ক জামদানি চালান।',
        reviewedByUsername: null,
        createdAt: '2026-11-07T06:30:00.000Z',
        reviewedAt: null,
      },
      {
        lotId: 'lot-seed-002',
        lotCode: 'LOT-261106-098',
        vendorId: '00000000-0000-4000-8000-000000000902',
        vendorCode: 'VND-002',
        vendorNameBn: 'হাজারীবাগ লেদার ক্রাফটস',
        productId: '00000000-0000-4000-8000-000000000102',
        variantId: '00000000-0000-4000-8000-000000000203',
        productNameBn: 'ফুল-গ্রেইন কাউহাইড লেদার এক্সিকিউটিভ ওয়ালেট',
        variantTitleBn: 'ভিন্টেজ ব্রাউন — RFID ব্লকিং',
        publicSku: 'BG-WAL-203',
        dispatchedQty: 25,
        qcAcceptedQty: 24,
        qcRejectedQty: 1,
        unitSupplierCostPoisha: 52000,
        challanRef: 'CH-HZB-2026-41',
        status: 'approved_stocked',
        noteBn: '২৪ পিস নিখুঁত, ১ পিস সেলাই ত্রুটির কারণে রিজেক্টেড।',
        reviewedByUsername: 'admin',
        createdAt: '2026-11-06T11:00:00.000Z',
        reviewedAt: '2026-11-06T14:20:00.000Z',
      },
    ],
    priceProposals: [
      {
        proposalId: 'prq-seed-001',
        vendorId: '00000000-0000-4000-8000-000000000901',
        vendorCode: 'VND-001',
        vendorNameBn: 'রূপগঞ্জ উইভার্স কনসাইনমেন্ট হাউজ',
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি (হাতে বোনা)',
        publicSku: 'BG-JAM-201',
        currentSupplierCostPoisha: 185000,
        currentSalePricePoisha: 245000,
        proposedSupplierCostPoisha: 190000,
        proposedSalePricePoisha: 255000,
        proposedPlatformMarginPoisha: 65000,
        proposedCommissionBp: 0,
        projectedPlatformMarginPoisha: 65000,
        reasonBn: 'রেশম সুতার দাম বাড়ায় প্রতি শাড়িতে ৫০ টাকা সাপ্লায়ার কস্ট সমন্বয় প্রস্তাব।',
        status: 'pending_review',
        reviewedByUsername: null,
        createdAt: '2026-11-07T07:15:00.000Z',
        reviewedAt: null,
      },
    ],
    flashCampaigns: [
      {
        campaignId: 'fls-seed-001',
        campaignCode: 'WINTER-JAM-200',
        titleBn: 'হেমন্ত ফ্ল্যাশ ডিল — জামদানি শাড়ি ২০০ টাকা ছাড় (মার্জিন-সেফ)',
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি (হাতে বোনা)',
        publicSku: 'BG-JAM-201',
        regularSalePricePoisha: 245000,
        supplierPayablePoisha: 185000,
        regularPlatformMarginPoisha: 60000,
        flashDiscountPoisha: 20000,
        flashSalePricePoisha: 225000,
        remainingPlatformMarginPoisha: 40000,
        maxUnitsQuota: 30,
        soldUnitsCount: 7,
        isActive: true,
        createdByUsername: 'admin',
        createdAt: '2026-11-06T09:00:00.000Z',
      },
    ],
    maturityBatches: [
      {
        batchId: 'MAT-261106-INIT',
        promotedEntriesCount: 2,
        totalPromotedPoisha: 289000,
        affectedVendorCodes: ['VND-001', 'VND-002'],
        executedByUsername: 'admin',
        executedAt: '2026-11-06T08:00:00.000Z',
        summaryBn:
          '৭-দিন হোল্ড পূর্ণ হওয়া ২টি এসক্রো এন্ট্রি (৳২,৮৯০) উত্তোলনযোগ্য (Available) বাকেটে প্রমোট হয়েছে।',
      },
    ],
    supplierProductOffers: [
      {
        offerId: 'spo-seed-001',
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        publicSku: 'BG-JAM-201',
        productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি (হাতে বোনা)',
        variantTitleBn: 'মেরুন ও গোল্ডেন জরি — ১২ হাত',
        vendorId: '00000000-0000-4000-8000-000000000901',
        vendorCode: 'VND-001',
        vendorNameBn: 'রূপগঞ্জ উইভার্স',
        internalVendorSku: 'VND001-JAM-MRN',
        supplierCostPoisha: 170000,
        supplierProfitPoisha: 30000,
        supplierPayablePoisha: 200000,
        salePricePoisha: 245000,
        platformMarginPoisha: 45000,
        stockAvailable: 14,
        leadTimeDays: 2,
        priorityRank: 1,
        isActive: true,
        updatedAt: '2026-11-06T08:00:00.000Z',
      },
      {
        offerId: 'spo-seed-002',
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        publicSku: 'BG-JAM-201',
        productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি (হাতে বোনা)',
        variantTitleBn: 'মেরুন ও গোল্ডেন জরি — ১২ হাত',
        vendorId: '00000000-0000-4000-8000-000000000903',
        vendorCode: 'VND-003',
        vendorNameBn: 'সুন্দরবন অর্গানিকস ও হ্যান্ডলুম',
        internalVendorSku: 'VND003-JAM-ALT',
        supplierCostPoisha: 165000,
        supplierProfitPoisha: 30000,
        supplierPayablePoisha: 195000,
        salePricePoisha: 245000,
        platformMarginPoisha: 50000,
        stockAvailable: 8,
        leadTimeDays: 3,
        priorityRank: 2,
        isActive: true,
        updatedAt: '2026-11-06T09:00:00.000Z',
      },
    ],
    fulfillmentGroups: [
      {
        groupId: 'vfg-seed-001',
        groupCode: 'VFG-ORD-261106-0001-VND001',
        orderNo: 'ORD-261106-0001',
        vendorId: '00000000-0000-4000-8000-000000000901',
        vendorCode: 'VND-001',
        vendorNameBn: 'রূপগঞ্জ উইভার্স',
        allocationPolicyUsed: 'priority_rank',
        fulfillmentStatus: 'allocated',
        totalUnits: 1,
        groupSaleSubtotalPoisha: 245000,
        groupSupplierCostPoisha: 170000,
        groupSupplierProfitPoisha: 30000,
        groupSupplierPayablePoisha: 200000,
        groupPlatformMarginPoisha: 45000,
        lines: [
          {
            variantId: '00000000-0000-4000-8000-000000000201',
            publicSku: 'BG-JAM-201',
            internalVendorSku: 'VND001-JAM-MRN',
            productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি (হাতে বোনা)',
            variantTitleBn: 'মেরুন ও গোল্ডেন জরি — ১২ হাত',
            quantity: 1,
            unitSupplierPayablePoisha: 200000,
            unitPlatformMarginPoisha: 45000,
            unitSalePricePoisha: 245000,
            lineSubtotalPoisha: 245000,
          },
        ],
        createdAt: '2026-11-06T06:35:00.000Z',
      },
    ],
    ledgerReversals: [
      {
        reversalId: 'rev-seed-001',
        reversalCode: 'REV-261107-001',
        originalLedgerEntryId: 'vled-seed-2',
        vendorId: '00000000-0000-4000-8000-000000000901',
        vendorCode: 'VND-001',
        vendorNameBn: 'রূপগঞ্জ উইভার্স',
        orderNo: 'ORD-261103-0098',
        originalAmountPoisha: 200000,
        reversalDebitPoisha: 200000,
        reversalCreditPoisha: 200000,
        correctedCreditPoisha: 190000,
        isBalancedDoubleEntry: true,
        reasonBn: 'আংশিক কিউসি ডিডাকশনের জন্য ১০০ টাকা সমন্বয় রিভার্সাল ও কারেকশন জার্নাল।',
        status: 'pending_checker_approval',
        createdByUsername: 'marketing_lead',
        approvedByUsername: null,
        usedEmergencyOverride: false,
        emergencyOverrideReasonBn: null,
        createdAt: '2026-11-07T08:30:00.000Z',
        resolvedAt: null,
      },
    ],
    customerRefunds: [
      {
        refundId: 'ref-seed-001',
        refundCode: 'REF-261107-001',
        orderNo: 'ORD-261106-0002',
        customerName: 'তানভীর আহমেদ',
        customerPhone: '01812345678',
        refundChannel: 'bkash_manual',
        refundAmountPoisha: 15000,
        vendorClawbackPoisha: 0,
        platformSubsidyPoisha: 15000,
        refundTrxId: 'BKRFD99812',
        reasonBn: 'অর্ডার ডিসপ্যাচের আগে গ্রাহকের অনুরোধে অগ্রিম ডেলিভারি চার্জ রিফান্ড।',
        status: 'approved_paid',
        requestedByUsername: 'marketing_lead',
        approvedByUsername: 'admin',
        createdAt: '2026-11-07T05:15:00.000Z',
        resolvedAt: '2026-11-07T06:00:00.000Z',
      },
    ],
  };
}

export function readPhase7Store(): Phase7PersistedStore {
  const parsed = readLocalJsonStore<Phase7PersistedStore>(PHASE7_STORE_PATH, {
    arrays: ['consignmentLots', 'priceProposals', 'flashCampaigns', 'maturityBatches'],
    optionalArrays: ['supplierProductOffers', 'fulfillmentGroups', 'ledgerReversals', 'customerRefunds'],
  });
  if (parsed) {
    return {
      ...parsed,
      priceProposals: parsed.priceProposals.map((proposal) => ({
        ...proposal,
        proposedPlatformMarginPoisha:
          proposal.proposedPlatformMarginPoisha ?? proposal.projectedPlatformMarginPoisha,
      })),
      supplierProductOffers: parsed.supplierProductOffers ?? [],
      fulfillmentGroups: parsed.fulfillmentGroups ?? [],
      ledgerReversals: parsed.ledgerReversals ?? [],
      customerRefunds: parsed.customerRefunds ?? [],
    };
  }
  const seed = createSeedPhase7Store();
  writePhase7Store(seed);
  return seed;
}

export function writePhase7Store(store: Phase7PersistedStore): void {
  writeLocalJsonStore(PHASE7_STORE_PATH, store);
}

// ============================================================================
// 3. CONSIGNMENT STOCK DISPATCH LOT & QC APPROVAL ENGINE
// ============================================================================

export function submitConsignmentDispatchLot(
  ctx: ActorSecurityContext,
  input: {
    variantId: string;
    dispatchedQty: number;
    challanRef: string;
    noteBn: string;
  }
): {
  success: boolean;
  errorBn?: string;
  lot?: ConsignmentDispatchLotRecord;
} {
  if (input.dispatchedQty < 1 || !Number.isInteger(input.dispatchedQty)) {
    return {
      success: false,
      errorBn: 'ডিসপ্যাচকৃত পণ্যের সংখ্যা কমপক্ষে ১ পূর্ণসংখ্যা হতে হবে।',
    };
  }

  const erp = readErpState();
  const p4b = readPhase4BStore();
  const store = readPhase7Store();
  const adminStore = readAdminStore();

  let matchedProduct = erp.products[0];
  let matchedVariant = matchedProduct?.variants[0];

  for (const prod of erp.products) {
    const v = prod.variants.find((vr) => vr.variantId === input.variantId);
    if (v) {
      matchedProduct = prod;
      matchedVariant = v;
      break;
    }
  }

  if (!matchedProduct || !matchedVariant) {
    return {
      success: false,
      errorBn: 'নির্বাচিত প্রোডাক্ট ভ্যারিয়েন্ট খুঁজে পাওয়া যায়নি।',
    };
  }

  // Enforce vendor ownership if actor is a vendor
  if (
    ctx.roleSlug === 'vendor' &&
    ctx.vendorId &&
    matchedProduct.vendorId !== ctx.vendorId
  ) {
    return {
      success: false,
      errorBn: 'আপনি শুধুমাত্র আপনার নিজস্ব ভেন্ডর পণ্যের চালান জমা দিতে পারবেন।',
    };
  }

  const vendorRec = p4b.vendors.find(
    (v) => v.vendorId === matchedProduct.vendorId
  );

  const nowIso = new Date().toISOString();
  const lot: ConsignmentDispatchLotRecord = {
    lotId: `lot-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    lotCode: `LOT-${nowIso.slice(2, 10).replace(/-/g, '')}-${cryptoRandomInt(100, 999)}`,
    vendorId: matchedProduct.vendorId,
    vendorCode: vendorRec?.vendorCode ?? matchedProduct.vendorCode,
    vendorNameBn: vendorRec?.businessNameBn ?? 'কনসাইনমেন্ট ভেন্ডর',
    productId: matchedProduct.productId,
    variantId: matchedVariant.variantId,
    productNameBn: matchedProduct.nameBn,
    variantTitleBn: matchedVariant.titleBn,
    publicSku: matchedVariant.publicSku,
    dispatchedQty: input.dispatchedQty,
    qcAcceptedQty: null,
    qcRejectedQty: null,
    unitSupplierCostPoisha: matchedVariant.supplierCostPoisha,
    challanRef: input.challanRef.trim(),
    status: 'pending_qc',
    noteBn: input.noteBn.trim(),
    qcProofUrl: null,
    dispatchedAt: nowIso,
    receivedAt: null,
    reviewedByUsername: null,
    createdAt: nowIso,
    reviewedAt: null,
  };

  store.consignmentLots.unshift(lot);
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'CONSIGNMENT_LOT_SUBMITTED',
    targetType: 'product',
    targetId: lot.lotCode,
    summaryBn: `${lot.vendorNameBn} কর্তৃক ${lot.publicSku}-এর ${lot.dispatchedQty} পিস কনসাইনমেন্ট চালান (${lot.lotCode}) জমা দেওয়া হয়েছে।`,
    metadata: {
      lotCode: lot.lotCode,
      variantId: lot.variantId,
      dispatchedQty: lot.dispatchedQty,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, lot };
}

export function reviewConsignmentDispatchLot(
  ctx: ActorSecurityContext,
  input: {
    lotId: string;
    decision: 'approve' | 'reject';
    qcRejectedQty?: number;
    noteBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  lot?: ConsignmentDispatchLotRecord;
  updatedStockAvailable?: number;
} {
  if (ctx.roleSlug === 'vendor') {
    return {
      success: false,
      errorBn: 'ভেন্ডর রোল থেকে ওয়্যারহাউস কিউসি অনুমোদন করা যাবে না।',
    };
  }

  const store = readPhase7Store();
  const erp = readErpState();
  const adminStore = readAdminStore();

  const lot = store.consignmentLots.find((l) => l.lotId === input.lotId);
  if (!lot) {
    return {
      success: false,
      errorBn: 'কনসাইনমেন্ট লট খুঁজে পাওয়া যায়নি।',
    };
  }

  if (lot.status !== 'pending_qc') {
    return {
      success: false,
      errorBn: `এই চালানটি ইতিমধ্যে (${lot.status}) নিষ্পত্তি হয়েছে।`,
    };
  }

  const rejectedQty = Math.max(
    0,
    Math.min(lot.dispatchedQty, Math.trunc(input.qcRejectedQty ?? 0))
  );
  const acceptedQty =
    input.decision === 'approve'
      ? Math.max(0, lot.dispatchedQty - rejectedQty)
      : 0;

  lot.status =
    input.decision === 'approve' && acceptedQty > 0
      ? 'approved_stocked'
      : 'rejected';
  lot.qcAcceptedQty = acceptedQty;
  lot.qcRejectedQty =
    input.decision === 'approve' ? rejectedQty : lot.dispatchedQty;
  lot.reviewedByUsername = ctx.username;
  lot.reviewedAt = new Date().toISOString();
  lot.receivedAt = lot.receivedAt ?? lot.reviewedAt;
  if (input.noteBn?.trim()) {
    lot.noteBn = input.noteBn.trim();
  }

  let updatedStockAvailable = 0;

  if (lot.status === 'approved_stocked' && acceptedQty > 0) {
    for (const prod of erp.products) {
      const vr = prod.variants.find((v) => v.variantId === lot.variantId);
      if (vr) {
        vr.stockOnHand += acceptedQty;
        vr.stockAvailable += acceptedQty;
        updatedStockAvailable = vr.stockAvailable;
        break;
      }
    }
    writeErpState(erp);
  }

  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: `CONSIGNMENT_LOT_${lot.status.toUpperCase()}`,
    targetType: 'product',
    targetId: lot.lotCode,
    summaryBn: `কনসাইনমেন্ট লট ${lot.lotCode} কিউসি সম্পন্ন: গৃহীত ${acceptedQty} পিস, রিজেক্টেড ${lot.qcRejectedQty} পিস।`,
    metadata: {
      lotCode: lot.lotCode,
      acceptedQty,
      rejectedQty: lot.qcRejectedQty,
      updatedStockAvailable,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    lot,
    updatedStockAvailable,
  };
}

export function recordAdminConsignmentIntake(
  ctx: ActorSecurityContext,
  input: {
    variantId: string;
    dispatchedQty: number;
    qcRejectedQty?: number;
    unitSupplierCostPoisha?: number;
    challanRef: string;
    dispatchedAt?: string;
    receivedAt?: string;
    qcProofUrl?: string;
    noteBn: string;
  }
): {
  success: boolean;
  errorBn?: string;
  lot?: ConsignmentDispatchLotRecord;
  updatedStockAvailable?: number;
} {
  if (ctx.roleSlug === 'vendor') {
    return {
      success: false,
      errorBn: 'ভেন্ডর রোল থেকে অ্যাডমিন স্টক গ্রহণ (Intake) রেকর্ড করা যাবে না।',
    };
  }

  const store = readPhase7Store();
  const erp = readErpState();
  const p4b = readPhase4BStore();
  const adminStore = readAdminStore();

  let matchedProduct = null;
  let matchedVariant = null;

  for (const prod of erp.products) {
    const vr = prod.variants.find((v) => v.variantId === input.variantId);
    if (vr) {
      matchedProduct = prod;
      matchedVariant = vr;
      break;
    }
  }

  if (!matchedProduct || !matchedVariant) {
    return {
      success: false,
      errorBn: 'নির্বাচিত প্রোডাক্ট ভ্যারিয়েন্টটি ক্যাটালগে পাওয়া যায়নি।',
    };
  }

  const dispatchedQty = Math.trunc(input.dispatchedQty);
  if (!Number.isFinite(dispatchedQty) || dispatchedQty < 1) {
    return {
      success: false,
      errorBn: 'পাঠানো পণ্যের পরিমাণ কমপক্ষে ১ হতে হবে।',
    };
  }

  const rejectedQty = Math.max(
    0,
    Math.min(dispatchedQty, Math.trunc(input.qcRejectedQty ?? 0))
  );
  const acceptedQty = Math.max(0, dispatchedQty - rejectedQty);

  const unitCostPoisha =
    ctx.roleSlug === 'super_admin' &&
    input.unitSupplierCostPoisha !== undefined &&
    Number.isSafeInteger(input.unitSupplierCostPoisha) &&
    input.unitSupplierCostPoisha > 0
      ? input.unitSupplierCostPoisha
      : matchedVariant.supplierCostPoisha;

  const parseIsoOrFallback = (raw: string | undefined, fallback: string) => {
    if (!raw || !raw.trim()) return fallback;
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? fallback : new Date(ms).toISOString();
  };

  const nowIso = new Date().toISOString();
  const dispatchedAt = parseIsoOrFallback(input.dispatchedAt, nowIso);
  const receivedAt = parseIsoOrFallback(input.receivedAt, nowIso);

  const vendorRec = p4b.vendors.find(
    (v) => v.vendorId === matchedProduct.vendorId
  );

  const lot: ConsignmentDispatchLotRecord = {
    lotId: `lot-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    lotCode: `LOT-${receivedAt.slice(2, 10).replace(/-/g, '')}-${cryptoRandomInt(100, 999)}`,
    vendorId: matchedProduct.vendorId,
    vendorCode: vendorRec?.vendorCode ?? matchedProduct.vendorCode,
    vendorNameBn: vendorRec?.businessNameBn ?? 'কনসাইনমেন্ট ভেন্ডর',
    productId: matchedProduct.productId,
    variantId: matchedVariant.variantId,
    productNameBn: matchedProduct.nameBn,
    variantTitleBn: matchedVariant.titleBn,
    publicSku: matchedVariant.publicSku,
    dispatchedQty,
    qcAcceptedQty: acceptedQty,
    qcRejectedQty: rejectedQty,
    unitSupplierCostPoisha: unitCostPoisha,
    challanRef: input.challanRef.trim(),
    status: acceptedQty > 0 ? 'approved_stocked' : 'rejected',
    noteBn: input.noteBn.trim(),
    qcProofUrl: input.qcProofUrl?.trim() ? input.qcProofUrl.trim() : null,
    dispatchedAt,
    receivedAt,
    reviewedByUsername: ctx.username,
    createdAt: dispatchedAt,
    reviewedAt: receivedAt,
  };

  let updatedStockAvailable = matchedVariant.stockAvailable;
  if (acceptedQty > 0) {
    matchedVariant.stockOnHand += acceptedQty;
    matchedVariant.stockAvailable += acceptedQty;
    updatedStockAvailable = matchedVariant.stockAvailable;
    writeErpState(erp);
  }

  store.consignmentLots.unshift(lot);
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'CONSIGNMENT_INTAKE_RECORDED',
    targetType: 'product',
    targetId: lot.lotCode,
    summaryBn: `${lot.vendorNameBn}-এর ${lot.publicSku} (${acceptedQty} পিস গৃহীত, ${rejectedQty} পিস রিজেক্টেড) চালান ${lot.challanRef} অ্যাডমিন দ্বারা গ্রহণ করা হয়েছে।`,
    metadata: {
      lotCode: lot.lotCode,
      vendorId: lot.vendorId,
      variantId: lot.variantId,
      dispatchedQty,
      acceptedQty,
      rejectedQty,
      unitSupplierCostPoisha: unitCostPoisha,
      dispatchedAt,
      receivedAt,
      updatedStockAvailable,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    lot,
    updatedStockAvailable,
  };
}

// ============================================================================
// 4. VENDOR COST & RETAIL PRICE PROPOSAL ENGINE
// ============================================================================

export function submitVendorPriceProposal(
  ctx: ActorSecurityContext,
  input: {
    variantId: string;
    proposedSupplierCostPoisha: Poisha;
    proposedSalePricePoisha: Poisha;
    reasonBn: string;
  }
): {
  success: boolean;
  errorBn?: string;
  proposal?: VendorPriceProposalRecord;
} {
  if (
    !Number.isInteger(input.proposedSupplierCostPoisha) ||
    !Number.isInteger(input.proposedSalePricePoisha) ||
    input.proposedSupplierCostPoisha < 100 ||
    input.proposedSalePricePoisha <= input.proposedSupplierCostPoisha
  ) {
    return {
      success: false,
      errorBn:
        'প্রস্তাবিত খুচরা বিক্রয়মূল্য অবশ্যই সাপ্লায়ার কস্টের চেয়ে বেশি এবং পূর্ণসংখ্যা পয়সায় হতে হবে।',
    };
  }

  const erp = readErpState();
  const p4b = readPhase4BStore();
  const store = readPhase7Store();
  const adminStore = readAdminStore();

  let matchedProduct = erp.products[0];
  let matchedVariant = matchedProduct?.variants[0];

  for (const prod of erp.products) {
    const v = prod.variants.find((vr) => vr.variantId === input.variantId);
    if (v) {
      matchedProduct = prod;
      matchedVariant = v;
      break;
    }
  }

  if (!matchedProduct || !matchedVariant) {
    return {
      success: false,
      errorBn: 'প্রোডাক্ট ভ্যারিয়েন্ট পাওয়া যায়নি।',
    };
  }

  if (
    ctx.roleSlug === 'vendor' &&
    ctx.vendorId &&
    matchedProduct.vendorId !== ctx.vendorId
  ) {
    return {
      success: false,
      errorBn: 'আপনি শুধুমাত্র নিজস্ব পণ্যের মূল্য পরিবর্তনের প্রস্তাব দিতে পারবেন।',
    };
  }

  const proposedSupplierPayablePoisha =
    input.proposedSupplierCostPoisha + matchedVariant.supplierProfitPoisha;
  const projectedMarginPoisha = Math.max(
    0,
    input.proposedSalePricePoisha - proposedSupplierPayablePoisha
  );
  const proposedPlatformMarginPoisha = projectedMarginPoisha;
  const proposedCommissionBp = 0;

  const vendorRec = p4b.vendors.find(
    (v) => v.vendorId === matchedProduct.vendorId
  );

  const proposal: VendorPriceProposalRecord = {
    proposalId: `prq-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    vendorId: matchedProduct.vendorId,
    vendorCode: vendorRec?.vendorCode ?? matchedProduct.vendorCode,
    vendorNameBn: vendorRec?.businessNameBn ?? 'কনসাইনমেন্ট ভেন্ডর',
    productId: matchedProduct.productId,
    variantId: matchedVariant.variantId,
    productNameBn: matchedProduct.nameBn,
    publicSku: matchedVariant.publicSku,
    currentSupplierCostPoisha: matchedVariant.supplierCostPoisha,
    currentSalePricePoisha: matchedVariant.salePricePoisha,
    proposedSupplierCostPoisha: input.proposedSupplierCostPoisha,
    proposedSalePricePoisha: input.proposedSalePricePoisha,
    proposedPlatformMarginPoisha,
    proposedCommissionBp,
    projectedPlatformMarginPoisha: projectedMarginPoisha,
    reasonBn: input.reasonBn.trim(),
    status: 'pending_review',
    reviewedByUsername: null,
    createdAt: new Date().toISOString(),
    reviewedAt: null,
  };

  store.priceProposals.unshift(proposal);
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'VENDOR_PRICE_PROPOSAL_SUBMITTED',
    targetType: 'product',
    targetId: proposal.publicSku,
    summaryBn: `${proposal.publicSku}-এর নতুন মূল্য প্রস্তাব জমা হয়েছে (বিক্রয়মূল্য: ${Math.round(proposal.proposedSalePricePoisha / 100)} টাকা)।`,
    metadata: {
      proposalId: proposal.proposalId,
      proposedSupplierCostPoisha: proposal.proposedSupplierCostPoisha,
      proposedSalePricePoisha: proposal.proposedSalePricePoisha,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, proposal };
}

export function resolveVendorPriceProposal(
  ctx: ActorSecurityContext,
  input: {
    proposalId: string;
    decision: 'approved' | 'rejected';
  }
): {
  success: boolean;
  errorBn?: string;
  proposal?: VendorPriceProposalRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন মূল্য পরিবর্তনের প্রস্তাব অনুমোদন বা প্রত্যাখ্যান করতে পারবেন।',
    };
  }

  const store = readPhase7Store();
  const erp = readErpState();
  const adminStore = readAdminStore();

  const proposal = store.priceProposals.find(
    (p) => p.proposalId === input.proposalId
  );
  if (!proposal) {
    return { success: false, errorBn: 'মূল্য প্রস্তাব খুঁজে পাওয়া যায়নি।' };
  }

  proposal.status = input.decision;
  proposal.reviewedByUsername = ctx.username;
  proposal.reviewedAt = new Date().toISOString();

  if (input.decision === 'approved') {
    for (const prod of erp.products) {
      const vr = prod.variants.find((v) => v.variantId === proposal.variantId);
      if (vr) {
        vr.supplierCostPoisha = proposal.proposedSupplierCostPoisha;
        vr.supplierPayablePoisha =
          proposal.proposedSupplierCostPoisha + vr.supplierProfitPoisha;
        vr.salePricePoisha = proposal.proposedSalePricePoisha;
        vr.platformMarginPoisha = Math.max(
          0,
          proposal.proposedSalePricePoisha - vr.supplierPayablePoisha
        );
        break;
      }
    }
    writeErpState(erp);
  }

  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: `VENDOR_PRICE_PROPOSAL_${input.decision.toUpperCase()}`,
    targetType: 'product',
    targetId: proposal.publicSku,
    summaryBn: `${proposal.publicSku}-এর মূল্য প্রস্তাব "${input.decision}" হিসেবে নিষ্পত্তি হয়েছে।`,
    metadata: {
      proposalId: proposal.proposalId,
      decision: input.decision,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, proposal };
}

// ============================================================================
// 5. MARGIN-SAFE FLASH-SALE CAMPAIGN BUILDER
// ============================================================================

export function createMarginSafeFlashCampaign(
  ctx: ActorSecurityContext,
  input: {
    campaignCode: string;
    titleBn: string;
    variantId: string;
    flashDiscountPoisha: Poisha;
    maxUnitsQuota: number;
  }
): {
  success: boolean;
  errorBn?: string;
  campaign?: FlashSaleCampaignRecord;
} {
  if (getStorefrontConfig(readErpState().siteSettings).flashCampaignsEnabled !== true) {
    return { success: false, errorBn: 'ফ্ল্যাশ-সেল ক্যাম্পেইন বন্ধ রাখা হয়েছে (D-08)।' };
  }
  if (ctx.roleSlug === 'vendor' || ctx.roleSlug === 'packaging_manager') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন বা মার্কেটিং ম্যানেজার ফ্ল্যাশ-সেল ক্যাম্পেইন তৈরি করতে পারবেন।',
    };
  }

  const erp = readErpState();
  const store = readPhase7Store();
  const adminStore = readAdminStore();

  let matchedProduct = erp.products[0];
  let matchedVariant = matchedProduct?.variants[0];

  for (const prod of erp.products) {
    const v = prod.variants.find((vr) => vr.variantId === input.variantId);
    if (v) {
      matchedProduct = prod;
      matchedVariant = v;
      break;
    }
  }

  if (!matchedProduct || !matchedVariant) {
    return { success: false, errorBn: 'প্রোডাক্ট ভ্যারিয়েন্ট পাওয়া যায়নি।' };
  }

  // Golden Rule Check: Flash discount MUST NOT exceed platformMarginPoisha
  if (input.flashDiscountPoisha >= matchedVariant.platformMarginPoisha) {
    return {
      success: false,
      errorBn: `ফ্ল্যাশ ডিসকাউন্ট (${Math.round(input.flashDiscountPoisha / 100)} টাকা) প্ল্যাটফর্ম মার্জিনের (${Math.round(matchedVariant.platformMarginPoisha / 100)} টাকা) সমান বা বেশি হতে পারবে না—সাপ্লায়ার প্রদেয় কখনোই কমানো যাবে না।`,
    };
  }

  const campaign: FlashSaleCampaignRecord = {
    campaignId: `fls-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    campaignCode: input.campaignCode.trim().toUpperCase(),
    titleBn: input.titleBn.trim(),
    productId: matchedProduct.productId,
    variantId: matchedVariant.variantId,
    productNameBn: matchedProduct.nameBn,
    publicSku: matchedVariant.publicSku,
    regularSalePricePoisha: matchedVariant.salePricePoisha,
    supplierPayablePoisha: matchedVariant.supplierPayablePoisha,
    regularPlatformMarginPoisha: matchedVariant.platformMarginPoisha,
    flashDiscountPoisha: input.flashDiscountPoisha,
    flashSalePricePoisha:
      matchedVariant.salePricePoisha - input.flashDiscountPoisha,
    remainingPlatformMarginPoisha:
      matchedVariant.platformMarginPoisha - input.flashDiscountPoisha,
    maxUnitsQuota: Math.max(1, Math.trunc(input.maxUnitsQuota)),
    soldUnitsCount: 0,
    isActive: true,
    createdByUsername: ctx.username,
    createdAt: new Date().toISOString(),
  };

  store.flashCampaigns.unshift(campaign);
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'MARGIN_SAFE_FLASH_CAMPAIGN_CREATED',
    targetType: 'product',
    targetId: campaign.campaignCode,
    summaryBn: `মার্জিন-সেফ ফ্ল্যাশ ক্যাম্পেইন "${campaign.campaignCode}" চালু হয়েছে (সাপ্লায়ার প্রদেয় অক্ষুণ্ণ: ${Math.round(campaign.supplierPayablePoisha / 100)} টাকা)।`,
    metadata: {
      campaignCode: campaign.campaignCode,
      flashDiscountPoisha: campaign.flashDiscountPoisha,
      remainingPlatformMarginPoisha: campaign.remainingPlatformMarginPoisha,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, campaign };
}

// ============================================================================
// 6. AUTOMATED ESCROW MATURITY PROMOTER (LOCKED -> AVAILABLE)
// ============================================================================

export type LockedEscrowDiagnosticStatus =
  | 'ready_to_release'
  | 'in_hold_countdown'
  | 'awaiting_remittance'
  | 'blocked';

export interface LockedEscrowDiagnosticDTO {
  sourceLedgerEntryId: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  orderNo: string;
  originalLockedPoisha: Poisha;
  alreadyUnlockedPoisha: Poisha;
  remainingLockedPoisha: Poisha;
  deliveredAt: string | null;
  maturesAt: string | null;
  remainingMs: number;
  remainingDays: number;
  isPastMaturity: boolean;
  requiresRemittance: boolean;
  collectionStatus: 'cod_remitted' | 'cod_awaiting_remittance' | 'prepaid_verified' | 'prepaid_unverified';
  status: LockedEscrowDiagnosticStatus;
  blockerCode: string | null;
  blockerBn: string | null;
  blockerEn: string | null;
  courierProvider: string | null;
  orderPaymentStatus: string | null;
  orderStatus: string | null;
}

export interface LockedEscrowDiagnosticsSummaryDTO {
  totalLockedOrders: number;
  readyCount: number;
  readyAmountPoisha: Poisha;
  countdownCount: number;
  countdownAmountPoisha: Poisha;
  awaitingRemittanceCount: number;
  awaitingRemittanceAmountPoisha: Poisha;
  blockedCount: number;
  blockedAmountPoisha: Poisha;
  overdueAwaitingRemittanceCount: number;
  overdueAwaitingRemittanceAmountPoisha: Poisha;
  items: LockedEscrowDiagnosticDTO[];
}

interface EvaluatedLockedEscrowEntry {
  source: ImmutableVendorLedgerRecord;
  remainingLockedPoisha: Poisha;
  alreadyUnlockedPoisha: Poisha;
  diagnostic: LockedEscrowDiagnosticDTO;
  eligibleForBatch: boolean;
  eligibleForEarlyRelease: boolean;
}

function getNextPartialSequence(existingIds: Set<string>, sourceId: string): number {
  let seq = 1;
  while (
    existingIds.has(`vle-mat-part-${sourceId}-${seq}`) ||
    existingIds.has(`vle-mat-part-offset-${sourceId}-${seq}`)
  ) {
    seq += 1;
  }
  return seq;
}

function evaluateLockedEscrowEntries(options?: {
  vendorId?: string;
  orderNo?: string;
  nowIso?: string;
}): {
  p4b: ReturnType<typeof readPhase4BStore>;
  store: ReturnType<typeof readPhase7Store>;
  hasLedgerCorruption: boolean;
  existingIds: Set<string>;
  evaluated: EvaluatedLockedEscrowEntry[];
} {
  const p4b = readPhase4BStore();
  const store = readPhase7Store();
  const erp = readErpState();
  const glStore = readPhase4GLStore();
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const hasLedgerCorruption = p4b.vendorLedger.some(
    (entry) => !Number.isSafeInteger(entry.amountPoisha) || !entry.escrowBucket
  );
  const existingIds = new Set(p4b.vendorLedger.map((entry) => entry.id));
  if (hasLedgerCorruption) {
    return { p4b, store, hasLedgerCorruption: true, existingIds, evaluated: [] };
  }

  const vendorNameById = new Map(p4b.vendors.map((v) => [v.vendorId, v.businessNameBn]));
  const orders = new Map(erp.orders.map((order) => [order.orderNo, order]));
  const lockedByOrder = new Map<string, ImmutableVendorLedgerRecord[]>();

  for (const entry of p4b.vendorLedger) {
    if (!entry.orderNo || entry.escrowBucket !== 'locked') continue;
    if (options?.vendorId && entry.vendorId !== options.vendorId) continue;
    if (options?.orderNo && entry.orderNo !== options.orderNo) continue;
    const key = JSON.stringify([entry.vendorId, entry.orderNo]);
    const group = lockedByOrder.get(key) ?? [];
    group.push(entry);
    lockedByOrder.set(key, group);
  }

  const evaluated: EvaluatedLockedEscrowEntry[] = [];

  for (const group of lockedByOrder.values()) {
    const sources = group.filter(
      (e) =>
        e.entryType === 'EARNING_LOCKED' &&
        e.amountPoisha > 0 &&
        !existingIds.has(`vle-mat-${e.id}`)
    );
    if (sources.length === 0) continue;
    const remainingLockedPoisha = group.reduce((total, entry) => total + entry.amountPoisha, 0);
    if (!Number.isSafeInteger(remainingLockedPoisha) || remainingLockedPoisha <= 0) {
      continue;
    }
    if (sources.length > 1) {
      const primary = sources[0]!;
      const orderNo = primary.orderNo!;
      const order = orders.get(orderNo);
      const totalOriginalPoisha = sources.reduce((sum, entry) => sum + entry.amountPoisha, 0);
      const sourceIds = new Set(sources.map((entry) => entry.id));
      const alreadyUnlockedPoisha = group
        .filter(
          (e) =>
            e.amountPoisha < 0 &&
            Array.from(sourceIds).some(
              (sid) => e.id === `vle-mat-offset-${sid}` || e.id.startsWith(`vle-mat-part-offset-${sid}-`)
            )
        )
        .reduce((sum, e) => sum + Math.abs(e.amountPoisha), 0);
      evaluated.push({
        source: primary,
        remainingLockedPoisha,
        alreadyUnlockedPoisha,
        eligibleForBatch: false,
        eligibleForEarlyRelease: false,
        diagnostic: {
          sourceLedgerEntryId: primary.id,
          vendorId: primary.vendorId,
          vendorCode: primary.vendorCode,
          vendorNameBn: vendorNameById.get(primary.vendorId) ?? primary.vendorCode,
          orderNo,
          originalLockedPoisha: totalOriginalPoisha,
          alreadyUnlockedPoisha,
          remainingLockedPoisha,
          deliveredAt: primary.deliveredAt ?? order?.deliveredAt ?? null,
          maturesAt: primary.maturesAt ?? null,
          remainingMs: 0,
          remainingDays: 0,
          isPastMaturity: false,
          requiresRemittance: Boolean(order && order.codCollectablePoisha > 0),
          collectionStatus: order?.codCollectablePoisha ? 'cod_awaiting_remittance' : 'prepaid_unverified',
          status: 'blocked',
          blockerCode: 'MULTIPLE_LOCKED_ENTRIES',
          blockerBn: 'একই অর্ডারে একাধিক লকড লেজার এন্ট্রি পাওয়া গেছে — ম্যানুয়াল লেজার সমন্বয় প্রয়োজন।',
          blockerEn: 'Multiple locked ledger entries found for this order — manual reconciliation required.',
          courierProvider: order?.courierProvider ?? null,
          orderPaymentStatus: order?.paymentStatus ?? null,
          orderStatus: order?.status ?? null,
        },
      });
      continue;
    }
    const source = sources[0]!;
    if (remainingLockedPoisha > source.amountPoisha) {
      continue;
    }
    const alreadyUnlockedPoisha = group
      .filter(
        (e) =>
          e.amountPoisha < 0 &&
          (e.id === `vle-mat-offset-${source.id}` ||
            e.id.startsWith(`vle-mat-part-offset-${source.id}-`))
      )
      .reduce((sum, e) => sum + Math.abs(e.amountPoisha), 0);
    const orderNo = source.orderNo!;
    const order = orders.get(orderNo);

    const maturesMs = source.maturesAt ? Date.parse(source.maturesAt) : NaN;
    const hasValidMaturity = Number.isFinite(maturesMs);
    const remainingMs = hasValidMaturity ? Math.max(0, maturesMs - nowMs) : 0;
    const remainingDays = hasValidMaturity ? Math.ceil(remainingMs / 86_400_000) : 0;
    const isPastMaturity = hasValidMaturity && maturesMs <= nowMs;

    const requiresRemittance = Boolean(order && order.codCollectablePoisha > 0);
    let collectionStatus: LockedEscrowDiagnosticDTO['collectionStatus'] = 'prepaid_unverified';
    if (order) {
      if (order.codCollectablePoisha > 0) {
        const reconciled =
          order.paymentStatus === 'remitted' &&
          isOrderRemittanceFullyReconciled(
            order.codCollectablePoisha,
            order.courierProvider,
            orderLinkedRemittances(orderNo, p4b.courierRemittanceLedger)
          );
        collectionStatus = reconciled ? 'cod_remitted' : 'cod_awaiting_remittance';
      } else {
        collectionStatus = order.paymentStatus === 'paid_verified' ? 'prepaid_verified' : 'prepaid_unverified';
      }
    }

    let status: LockedEscrowDiagnosticStatus = 'ready_to_release';
    let blockerCode: string | null = null;
    let blockerBn: string | null = null;
    let blockerEn: string | null = null;
    let canReleaseIgnoringMaturity = true;

    const hasRefund = (store.customerRefunds ?? []).some(
      (refund) => refund.orderNo === orderNo && refund.status !== 'rejected'
    );
    const hasPendingReversal = (store.ledgerReversals ?? []).some(
      (rev) => rev.vendorId === source.vendorId && rev.orderNo === orderNo && rev.status === 'pending_checker_approval'
    );
    const hasReturnResolution = p4b.returnResolutions.some((resolution) => resolution.orderNo === orderNo);
    const hasReturnedParcel = (p4b.manualCourierParcels ?? []).some(
      (parcel) => parcel.orderNo === orderNo && parcel.status === 'returned'
    );
    const activeDispute = (glStore.disputeHolds ?? []).find(
      (d) => d.orderNo === orderNo && d.vendorId === source.vendorId && d.status === 'ACTIVE_HOLD'
    );

    if (!order) {
      status = 'blocked';
      blockerCode = 'ORDER_NOT_FOUND';
      blockerBn = 'অর্ডার সিস্টেমে খুঁজে পাওয়া যায়নি।';
      blockerEn = 'Order not found in ERP system.';
      canReleaseIgnoringMaturity = false;
    } else if (order.status !== 'delivered') {
      status = 'blocked';
      blockerCode = 'ORDER_NOT_DELIVERED';
      blockerBn = `অর্ডারটি এখনো delivered অবস্থায় নেই (বর্তমান স্ট্যাটাস: ${order.status})।`;
      blockerEn = `Order is not in delivered status (current status: ${order.status}).`;
      canReleaseIgnoringMaturity = false;
    } else if (!hasValidMaturity) {
      status = 'blocked';
      blockerCode = 'INVALID_MATURITY_DATE';
      blockerBn = 'হোল্ড ম্যাচুরিটি তারিখ সঠিক নয়।';
      blockerEn = 'Invalid escrow maturity date.';
      canReleaseIgnoringMaturity = false;
    } else if (hasRefund) {
      status = 'blocked';
      blockerCode = 'ACTIVE_REFUND';
      blockerBn = 'এই অর্ডারে সক্রিয় কাস্টমার রিফান্ড রয়েছে।';
      blockerEn = 'Active customer refund exists for this order.';
      canReleaseIgnoringMaturity = false;
    } else if (hasPendingReversal) {
      status = 'blocked';
      blockerCode = 'PENDING_REVERSAL';
      blockerBn = 'অমীমাংসিত লেজার রিভার্সাল অনুমোদনের অপেক্ষায় আছে।';
      blockerEn = 'Pending ledger reversal requires approval.';
      canReleaseIgnoringMaturity = false;
    } else if (hasReturnResolution || hasReturnedParcel) {
      status = 'blocked';
      blockerCode = hasReturnResolution ? 'RETURN_RESOLUTION_EXISTS' : 'PARCEL_RETURNED';
      blockerBn = 'অর্ডার/পার্সেল রিটার্ন প্রক্রিয়ার আওতায় আছে।';
      blockerEn = 'Order or parcel is flagged as returned.';
      canReleaseIgnoringMaturity = false;
    } else if (activeDispute) {
      status = 'blocked';
      blockerCode = 'ACTIVE_DISPUTE_HOLD';
      blockerBn = `DISPUTE_HOLD_ACTIVE_RELEASE_BLOCKED: সক্রিয় ডিসপিউট হোল্ড (${activeDispute.disputeId}) রয়েছে।`;
      blockerEn = `DISPUTE_HOLD_ACTIVE_RELEASE_BLOCKED: Active dispute hold (${activeDispute.disputeId}) blocks release.`;
      canReleaseIgnoringMaturity = false;
    } else {
      const { advancePaidPoisha, codCollectablePoisha, totalPayablePoisha } = order;
      const paymentMathOk =
        [advancePaidPoisha, codCollectablePoisha, totalPayablePoisha].every(Number.isSafeInteger) &&
        advancePaidPoisha >= 0 &&
        codCollectablePoisha >= 0 &&
        totalPayablePoisha > 0 &&
        advancePaidPoisha + codCollectablePoisha === totalPayablePoisha;

      let advanceReceiptsOk = true;
      if (paymentMathOk && advancePaidPoisha > 0) {
        const receipts = (erp.manualBkashSubmissions ?? []).filter(
          (row) => row.orderNo === orderNo && row.status === 'approved'
        );
        const references = receipts.map((row) => row.trxId.trim().toUpperCase());
        advanceReceiptsOk =
          !receipts.some(
            (row, index) =>
              !references[index] ||
              !row.reviewedAt ||
              !Number.isSafeInteger(row.submittedAmountPoisha) ||
              row.submittedAmountPoisha <= 0
          ) &&
          new Set(references).size === receipts.length &&
          receipts.reduce((total, row) => total + row.submittedAmountPoisha, 0) === advancePaidPoisha;
      }

      const vendorLines = erp.orderLines.filter(
        (line) => line.orderId === order.id && line.vendorId === source.vendorId
      );
      const snapPayable = vendorLines.reduce(
        (sum, line) => sum + line.snapSupplierPayablePoisha * line.quantity,
        0
      );
      const lineLedgerOk = Number.isSafeInteger(snapPayable) && snapPayable === source.amountPoisha;

      if (!paymentMathOk) {
        status = 'blocked';
        blockerCode = 'INVALID_ORDER_PAYMENT_MATH';
        blockerBn = 'অর্ডারের পেমেন্ট হিসাবে অসংগতি পাওয়া গেছে।';
        blockerEn = 'Order payment total mismatch.';
        canReleaseIgnoringMaturity = false;
      } else if (!advanceReceiptsOk) {
        status = 'blocked';
        blockerCode = 'UNVERIFIED_ADVANCE_RECEIPT';
        blockerBn = 'অ্যাডভান্স পেমেন্টের যাচাইকৃত রসিদ মিলছে না।';
        blockerEn = 'Approved advance payment receipt does not match order advance.';
        canReleaseIgnoringMaturity = false;
      } else if (!lineLedgerOk) {
        status = 'blocked';
        blockerCode = 'LINE_LEDGER_MISMATCH';
        blockerBn = 'অর্ডার লাইন ও ভেন্ডর লেজারের পরিমাণ মিলছে না।';
        blockerEn = 'Order line payable snapshot does not match locked ledger entry.';
        canReleaseIgnoringMaturity = false;
      } else if (collectionStatus === 'cod_awaiting_remittance') {
        status = 'awaiting_remittance';
        blockerCode = 'COD_AWAITING_REMITTANCE';
        blockerBn = isPastMaturity
          ? 'হোল্ড সময় পূর্ণ — কিন্তু কুরিয়ার COD রেমিট্যান্স এখনো সম্পূর্ণ সমন্বয় হয়নি।'
          : 'কুরিয়ার COD রেমিট্যান্স সম্পূর্ণ সমন্বয়ের অপেক্ষায় আছে।';
        blockerEn = isPastMaturity
          ? 'Hold expired, awaiting full courier COD remittance reconciliation.'
          : 'Awaiting full courier COD remittance reconciliation.';
        canReleaseIgnoringMaturity = false;
      } else if (collectionStatus === 'prepaid_unverified') {
        status = 'awaiting_remittance';
        blockerCode = 'PREPAID_NOT_VERIFIED';
        blockerBn = 'প্রিপেইড পেমেন্ট এখনো verified হিসেবে নিশ্চিত হয়নি।';
        blockerEn = 'Prepaid payment is not verified yet.';
        canReleaseIgnoringMaturity = false;
      } else if (!isPastMaturity) {
        status = 'in_hold_countdown';
        blockerCode = 'HOLD_PERIOD_ACTIVE';
        blockerBn = `হোল্ড পিরিয়ড চলছে — আর প্রায় ${remainingDays} দিন বাকি।`;
        blockerEn = `Hold period active (${remainingDays} day(s) remaining).`;
        canReleaseIgnoringMaturity = true;
      }
    }

    evaluated.push({
      source,
      remainingLockedPoisha,
      alreadyUnlockedPoisha,
      eligibleForBatch: status === 'ready_to_release',
      eligibleForEarlyRelease: canReleaseIgnoringMaturity,
      diagnostic: {
        sourceLedgerEntryId: source.id,
        vendorId: source.vendorId,
        vendorCode: source.vendorCode,
        vendorNameBn: vendorNameById.get(source.vendorId) ?? source.vendorCode,
        orderNo,
        originalLockedPoisha: source.amountPoisha,
        alreadyUnlockedPoisha,
        remainingLockedPoisha,
        deliveredAt: source.deliveredAt ?? order?.deliveredAt ?? null,
        maturesAt: source.maturesAt ?? null,
        remainingMs,
        remainingDays,
        isPastMaturity,
        requiresRemittance,
        collectionStatus,
        status,
        blockerCode,
        blockerBn,
        blockerEn,
        courierProvider: order?.courierProvider ?? null,
        orderPaymentStatus: order?.paymentStatus ?? null,
        orderStatus: order?.status ?? null,
      },
    });
  }

  evaluated.sort((a, b) => {
    const rank: Record<LockedEscrowDiagnosticStatus, number> = {
      ready_to_release: 0,
      awaiting_remittance: 1,
      in_hold_countdown: 2,
      blocked: 3,
    };
    if (rank[a.diagnostic.status] !== rank[b.diagnostic.status]) {
      return rank[a.diagnostic.status] - rank[b.diagnostic.status];
    }
    const ma = a.diagnostic.maturesAt ? Date.parse(a.diagnostic.maturesAt) : Number.MAX_SAFE_INTEGER;
    const mb = b.diagnostic.maturesAt ? Date.parse(b.diagnostic.maturesAt) : Number.MAX_SAFE_INTEGER;
    return ma - mb;
  });

  return { p4b, store, hasLedgerCorruption: false, existingIds, evaluated };
}

export function getLockedEscrowDiagnostics(options?: {
  vendorId?: string;
  nowIso?: string;
}): LockedEscrowDiagnosticsSummaryDTO {
  const { evaluated } = evaluateLockedEscrowEntries(options);
  const summary: LockedEscrowDiagnosticsSummaryDTO = {
    totalLockedOrders: evaluated.length,
    readyCount: 0,
    readyAmountPoisha: 0,
    countdownCount: 0,
    countdownAmountPoisha: 0,
    awaitingRemittanceCount: 0,
    awaitingRemittanceAmountPoisha: 0,
    blockedCount: 0,
    blockedAmountPoisha: 0,
    overdueAwaitingRemittanceCount: 0,
    overdueAwaitingRemittanceAmountPoisha: 0,
    items: evaluated.map((row) => row.diagnostic),
  };

  for (const row of evaluated) {
    const d = row.diagnostic;
    if (d.status === 'ready_to_release') {
      summary.readyCount += 1;
      summary.readyAmountPoisha += d.remainingLockedPoisha;
    } else if (d.status === 'in_hold_countdown') {
      summary.countdownCount += 1;
      summary.countdownAmountPoisha += d.remainingLockedPoisha;
    } else if (d.status === 'awaiting_remittance') {
      summary.awaitingRemittanceCount += 1;
      summary.awaitingRemittanceAmountPoisha += d.remainingLockedPoisha;
      if (d.isPastMaturity) {
        summary.overdueAwaitingRemittanceCount += 1;
        summary.overdueAwaitingRemittanceAmountPoisha += d.remainingLockedPoisha;
      }
    } else {
      summary.blockedCount += 1;
      summary.blockedAmountPoisha += d.remainingLockedPoisha;
    }
  }
  return summary;
}

export function promoteMaturedEscrowEntriesBatch(
  ctx: ActorSecurityContext,
  forcePromoteAllLocked = false,
  earlyRelease?: {
    vendorId: string;
    orderNo: string;
    expectedAmountPoisha: number;
    releaseAmountPoisha?: number;
    reasonBn: string;
    totpCode?: string;
  },
  options?: {
    vendorId?: string;
    triggerSource?: 'admin_manual' | 'system_auto' | 'cron' | 'vendor_payout' | 'vendor_workspace';
  },
): {
  success: boolean;
  errorBn?: string;
  batch?: EscrowMaturityBatchRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন এসক্রো ম্যাচুরিটি প্রমোশন ব্যাচ রান করতে পারবেন।',
    };
  }
  if (forcePromoteAllLocked) {
    return { success: false, errorBn: 'হোল্ড সময় ও আদায় যাচাই এড়িয়ে অর্থ ছাড় করা যাবে না।' };
  }
  if (readPhase4CStore().emergencyStopActive === true) {
    return {
      success: false,
      errorBn: earlyRelease
        ? 'জরুরি স্টপ চালু থাকলে আগাম ছাড় দেওয়া যাবে না।'
        : 'জরুরি স্টপ চালু থাকলে এসক্রো ম্যাচুরিটি ছাড় চালানো যাবে না।',
    };
  }
  const triggerSource = options?.triggerSource ?? 'admin_manual';
  const reason = earlyRelease?.reasonBn.trim();
  if (earlyRelease && (!reason || reason.length < 10 || reason.length > 400)) {
    return { success: false, errorBn: 'আগাম ছাড়ের কারণ ১০–৪০০ অক্ষরে লিখুন।' };
  }

  const nowIso = new Date().toISOString();
  const evaluation = evaluateLockedEscrowEntries({
    vendorId: earlyRelease?.vendorId ?? options?.vendorId,
    orderNo: earlyRelease?.orderNo,
    nowIso,
  });

  if (evaluation.hasLedgerCorruption) {
    return { success: false, errorBn: 'লেজারে অসংগতি আছে। ইতিহাস অক্ষুণ্ণ রেখে সমন্বয় করুন।' };
  }

  const { p4b, store, existingIds } = evaluation;
  const eligibleLocked = evaluation.evaluated
    .filter((item) => (earlyRelease ? item.eligibleForEarlyRelease : item.eligibleForBatch))
    .map((item) => ({
      source: item.source,
      remainingLockedPoisha: item.remainingLockedPoisha,
    }));

  let targetReleaseAmountPoisha: Poisha | null = null;
  let isPartialRelease = false;

  if (earlyRelease) {
    if (eligibleLocked.length !== 1) {
      const candidate = evaluation.evaluated[0]?.diagnostic;
      const hint = candidate?.blockerBn ? ` কারণ: ${candidate.blockerBn}` : '';
      return {
        success: false,
        errorBn: `অর্ডারটি ছাড়ের যোগ্য নয়। ডেলিভারি, আদায়, রিটার্ন ও লেজার মিলিয়ে আবার চেষ্টা করুন।${hint}`,
      };
    }
    const remaining = eligibleLocked[0]!.remainingLockedPoisha;
    if (remaining !== earlyRelease.expectedAmountPoisha) {
      return {
        success: false,
        errorBn: 'হিসাব বদলেছে। পেজ রিফ্রেশ করে বর্তমান বাকি লকড অঙ্ক দেখে আবার চেষ্টা করুন।',
      };
    }
    const requested = earlyRelease.releaseAmountPoisha ?? remaining;
    if (!Number.isSafeInteger(requested) || requested <= 0 || requested > remaining) {
      return {
        success: false,
        errorBn: `আনলকের পরিমাণ ৳০.০১ থেকে ৳${(remaining / 100).toFixed(2)}-এর মধ্যে পূর্ণ পয়সায় হতে হবে।`,
      };
    }
    targetReleaseAmountPoisha = requested;
    isPartialRelease = requested < remaining;
  }

  if (earlyRelease && (ctx.require2fa || ctx.totpEnrolled)) {
    const code = earlyRelease.totpCode ?? '';
    if (!ctx.totpEnrolled || !/^\d{6}$/.test(code) || !verifyAdminActorTotp(ctx.userId, code, { enforceReplayGuard: true }).valid) {
      return { success: false, errorBn: 'আগাম ছাড়ের জন্য নতুন ৬-সংখ্যার অথেন্টিকেটর কোড দিন।' };
    }
  }

  let totalPromotedPoisha = 0;
  let promotedEntriesCount = 0;
  let blockedJournals = 0;
  let remainingAfterReleasePoisha = 0;
  const affectedVendors = new Set<string>();
  const affectedOrderNos = new Set<string>();

  for (const { source: lockedEntry, remainingLockedPoisha } of eligibleLocked) {
    const releaseAmount = earlyRelease && targetReleaseAmountPoisha !== null
      ? targetReleaseAmountPoisha
      : remainingLockedPoisha;
    const partial = releaseAmount < remainingLockedPoisha;
    const seq = partial ? getNextPartialSequence(existingIds, lockedEntry.id) : 0;
    const matEntryId = partial
      ? `vle-mat-part-${lockedEntry.id}-${seq}`
      : `vle-mat-${lockedEntry.id}`;
    const offsetEntryId = partial
      ? `vle-mat-part-offset-${lockedEntry.id}-${seq}`
      : `vle-mat-offset-${lockedEntry.id}`;
    const glKey = partial
      ? `gl-escrow-mat-${lockedEntry.id}-part-${seq}`
      : `gl-escrow-mat-${lockedEntry.id}`;

    // The subledger must not release money the accounting engine refuses to post.
    const posted = postEscrowMaturityReleaseJournal({
      orderNo: lockedEntry.orderNo ?? lockedEntry.id,
      vendorId: lockedEntry.vendorId,
      amountPoisha: releaseAmount,
      actorUsername: ctx.username,
      idempotencyKey: glKey,
      earlyReleaseReasonBn: reason,
    });
    if (!posted.success) {
      if (earlyRelease) return { success: false, errorBn: posted.errorBn };
      blockedJournals += 1;
      continue;
    }

    const leftAfter = remainingLockedPoisha - releaseAmount;
    const newEntry: ImmutableVendorLedgerRecord = {
      id: matEntryId,
      vendorId: lockedEntry.vendorId,
      vendorCode: lockedEntry.vendorCode,
      orderNo: lockedEntry.orderNo,
      orderItemId: lockedEntry.orderItemId ?? null,
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: releaseAmount,
      deliveredAt: lockedEntry.deliveredAt ?? nowIso,
      maturesAt: nowIso,
      descriptionBn: earlyRelease
        ? partial
          ? `অর্ডার ${lockedEntry.orderNo}-এর এসক্রো থেকে আংশিক ৳${(releaseAmount / 100).toFixed(2)} আগাম ছাড় হয়েছে (বাকি লকড: ৳${(leftAfter / 100).toFixed(2)})। টাকা পাঠানো হয়নি।`
          : `অর্ডার ${lockedEntry.orderNo}-এর এসক্রো আগাম ছাড় হয়েছে। টাকা পাঠানো হয়নি।`
        : partial
        ? `হোল্ডের মেয়াদ শেষে অর্ডার ${lockedEntry.orderNo}-এর আংশিক ৳${(releaseAmount / 100).toFixed(2)} উত্তোলনযোগ্য হয়েছে।`
        : `হোল্ডের মেয়াদ শেষে অর্ডার ${lockedEntry.orderNo}-এর অর্থ উত্তোলনযোগ্য ব্যালেন্সে যোগ হয়েছে।`,
      recordedByUsername: ctx.username,
      createdAt: nowIso,
    };
    p4b.vendorLedger.unshift(
      {
        ...newEntry,
        id: offsetEntryId,
        entryType: 'MANUAL_ADJUSTMENT',
        escrowBucket: 'locked',
        amountPoisha: -releaseAmount,
        descriptionBn: partial
          ? `আংশিক ম্যাচুরিটি ট্রান্সফার (${seq}): ${lockedEntry.id}`
          : `ম্যাচুরিটি ট্রান্সফার: ${lockedEntry.id}`,
      },
      newEntry
    );
    existingIds.add(matEntryId);
    existingIds.add(offsetEntryId);
    totalPromotedPoisha += releaseAmount;
    promotedEntriesCount += 1;
    remainingAfterReleasePoisha = leftAfter;
    affectedVendors.add(lockedEntry.vendorCode);
    if (lockedEntry.orderNo) affectedOrderNos.add(lockedEntry.orderNo);
  }

  if (promotedEntriesCount > 0) writePhase4BStore(p4b);

  const batch: EscrowMaturityBatchRecord = {
    batchId: `MAT-${crypto.randomUUID()}`,
    promotedEntriesCount,
    totalPromotedPoisha,
    affectedVendorCodes: Array.from(affectedVendors),
    executedByUsername: ctx.username,
    executedAt: nowIso,
    summaryBn: (promotedEntriesCount > 0
      ? earlyRelease && isPartialRelease
        ? `অর্ডার ${earlyRelease.orderNo}-এর লকড এসক্রো থেকে আংশিক ৳${(totalPromotedPoisha / 100).toFixed(2)} উত্তোলনযোগ্য হয়েছে (বাকি লকড: ৳${(remainingAfterReleasePoisha / 100).toFixed(2)})। টাকা পাঠানো হয়নি।`
        : `${promotedEntriesCount}টি লকড এসক্রো এন্ট্রি (মোট ৳${(totalPromotedPoisha / 100).toFixed(2)}) উত্তোলনযোগ্য হয়েছে। টাকা পাঠানো হয়নি।`
      : 'এই মুহূর্তে কোনো লকড এসক্রো এন্ট্রি উত্তোলনযোগ্য হয়নি।') +
      (blockedJournals > 0 ? ` ${blockedJournals}টি জার্নাল পোস্ট করা যায়নি; সংশ্লিষ্ট অর্থ লকড আছে।` : ''),
  };

  if (promotedEntriesCount > 0 || triggerSource === 'admin_manual') {
    store.maturityBatches.unshift(batch);
    writePhase7Store(store);

    const adminStore = readAdminStore();
    appendImmutableAuditLog(adminStore, {
      actorUserId: ctx.userId,
      actorUsername: ctx.username,
      actorRole: ctx.roleSlug,
      actionCode: earlyRelease ? 'VENDOR_ESCROW_EARLY_RELEASE' : 'ESCROW_MATURITY_BATCH_EXECUTED',
      targetType: 'system',
      targetId: batch.batchId,
      summaryBn: batch.summaryBn,
      metadata: {
        promotedEntriesCount: batch.promotedEntriesCount,
        totalPromotedPoisha: batch.totalPromotedPoisha,
        unlockedAmountPoisha: batch.totalPromotedPoisha,
        triggerSource,
        ...(options?.vendorId ? { vendorId: options.vendorId } : {}),
        ...(earlyRelease
          ? {
              vendorId: earlyRelease.vendorId,
              orderNo: earlyRelease.orderNo,
              reasonBn: reason,
              releaseType: isPartialRelease ? 'partial' : 'full',
              remainingLockedPoisha: remainingAfterReleasePoisha,
              sourceLedgerEntryId: eligibleLocked[0]?.source.id,
            }
          : {
              releaseType: 'full',
              remainingLockedPoisha: 0,
              ...(affectedOrderNos.size === 1 ? { orderNo: Array.from(affectedOrderNos)[0] } : {}),
              ...(affectedOrderNos.size > 0 ? { orderNos: Array.from(affectedOrderNos) } : {}),
            }),
      },
    });
    writeAdminStore(adminStore);
  }

  return { success: true, batch };
}

export function autoPromoteEligibleEscrowSafe(options: {
  trigger: 'remittance' | 'order_delivered' | 'cron' | 'vendor_payout' | 'vendor_workspace';
  vendorId?: string;
  orderNo?: string;
}): {
  promotedCount: number;
  totalPromotedPoisha: Poisha;
  batchId?: string;
  skippedReason?: string;
} {
  if (readPhase4CStore().emergencyStopActive === true) {
    return { promotedCount: 0, totalPromotedPoisha: 0, skippedReason: 'emergency_stop' };
  }
  const diagnostics = getLockedEscrowDiagnostics({ vendorId: options.vendorId });
  const hasReady = options.orderNo
    ? diagnostics.items.some((item) => item.orderNo === options.orderNo && item.status === 'ready_to_release')
    : diagnostics.readyCount > 0;
  if (!hasReady) {
    return { promotedCount: 0, totalPromotedPoisha: 0, skippedReason: 'none_ready' };
  }

  const systemCtx: ActorSecurityContext = {
    userId: 'system-auto-maturity',
    username: 'system_auto_maturity',
    roleSlug: 'super_admin',
    vendorId: null,
    mustChangePassword: false,
    totpEnrolled: false,
    require2fa: false,
    maxDiscountBp: 0,
    maskCustomerPiiForVendor: true,
  };

  const triggerSource =
    options.trigger === 'cron'
      ? 'cron'
      : options.trigger === 'vendor_payout'
      ? 'vendor_payout'
      : options.trigger === 'vendor_workspace'
      ? 'vendor_workspace'
      : 'system_auto';

  const result = promoteMaturedEscrowEntriesBatch(systemCtx, false, undefined, {
    vendorId: options.vendorId,
    triggerSource,
  });

  if (!result.success || !result.batch) {
    return { promotedCount: 0, totalPromotedPoisha: 0, skippedReason: 'promotion_skipped' };
  }
  return {
    promotedCount: result.batch.promotedEntriesCount,
    totalPromotedPoisha: result.batch.totalPromotedPoisha,
    batchId: result.batch.batchId,
  };
}

// ============================================================================
// 7. EXECUTIVE BDT DOUBLE-ENTRY ACCOUNTING & VAT/TAX LEDGER
// ============================================================================

export function computeExecutiveAccountingSummary(
  ctx: ActorSecurityContext
): ExecutiveAccountingSummaryDTO | null {
  if (ctx.roleSlug !== 'super_admin') {
    return null;
  }

  const erp = readErpState();
  const p4b = readPhase4BStore();
  const p4c = readPhase4CStore();
  // The same delivered-order snapshots drive P&L and VAT. Catalog counters and
  // current variant prices are not historical financial transactions.
  const pnl = computeFinancialMoneyMapAndPnl(ctx)!;
  const totalDeliveredGrossRevenuePoisha = pnl.deliveredGrossSalesPoisha ?? 0;
  let totalCashRemittedAndAdvancePoisha = 0;
  const totalCourierUnsettledReceivablePoisha = pnl.courierDeliveredUnsettledCodPoisha;
  const grossPlatformCommissionEarnedPoisha = totalDeliveredGrossRevenuePoisha - (pnl.totalSupplierPayablePoisha ?? 0);
  const totalPromoAndFlashSubsidyPoisha = pnl.totalPromoDiscountPoisha ?? 0;

  const p7 = readPhase7Store();
  const totalRefundedPoisha = (p7.customerRefunds ?? [])
    .filter((r) => r.status === 'approved_paid')
    .reduce((acc, r) => acc + r.refundAmountPoisha, 0);

  for (const ord of erp.orders) {
    totalCashRemittedAndAdvancePoisha += ord.advancePaidPoisha;
  }

  for (const rem of p4b.courierRemittanceLedger) {
    totalCashRemittedAndAdvancePoisha += rem.remittedAmountPoisha;
  }

  // Net disbursed customer refunds so refunded advances never inflate cash received (REG-011).
  totalCashRemittedAndAdvancePoisha = Math.max(
    0,
    totalCashRemittedAndAdvancePoisha - totalRefundedPoisha
  );

  const totalVendorPendingLiabilityPoisha = pnl.vendorPendingPoisha;
  const totalVendorLockedLiabilityPoisha = pnl.vendorLockedPoisha;
  const totalVendorAvailableLiabilityPoisha = pnl.vendorAvailablePoisha;
  const totalVendorPayoutHoldLiabilityPoisha = pnl.vendorPayoutHoldPoisha;

  const totalVendorPaidDisbursedPoisha = p4b.payoutRequests
    .filter((p) => p.status === 'paid')
    .reduce((acc, p) => acc + p.requestedAmountPoisha, 0);

  const totalOperatingAndAdExpensesPoisha = p4c.expenses.reduce(
    (acc, e) => acc + e.amountPoisha,
    0
  );

  const netCommissionAfterPromoPoisha = grossPlatformCommissionEarnedPoisha - totalPromoAndFlashSubsidyPoisha;

  const rawVatBps = erp.siteSettings.vatOnMarginBps;
  const vatOnMarginBps =
    typeof rawVatBps === 'number' && Number.isSafeInteger(rawVatBps) && rawVatBps >= 0 && rawVatBps <= 2500
      ? rawVatBps
      : 500;

  // VAT calculated strictly on Net Platform Commission Margin (never on Vendor Principal)
  const estimatedVatOnMarginPoisha = applyBasisPointsHalfUp(
    Math.max(0, netCommissionAfterPromoPoisha),
    vatOnMarginBps
  );

  const netRetainedPlatformProfitPoisha =
    (pnl.autoNetProfitPoisha ?? 0) - estimatedVatOnMarginPoisha;

  const sample10kPoisha = 1000000; // 10,000 BDT = 1,000,000 poisha
  const payoutFeeSchedule = [
    {
      methodNameBn: 'বিকাশ ক্যাশআউট / এজেন্ট পেআউট (১.৮৫%)',
      feeRateBp: 185,
      sample10kPayoutGrossPoisha: sample10kPoisha,
      sample10kFeeDeductedPoisha: applyBasisPointsHalfUp(sample10kPoisha, 185),
      sample10kNetReceivedPoisha:
        sample10kPoisha - applyBasisPointsHalfUp(sample10kPoisha, 185),
    },
    {
      methodNameBn: 'ব্যাংক EFT / BEFTN ট্রান্সফার (০% চার্জ)',
      feeRateBp: 0,
      sample10kPayoutGrossPoisha: sample10kPoisha,
      sample10kFeeDeductedPoisha: 0,
      sample10kNetReceivedPoisha: sample10kPoisha,
    },
  ];

  return {
    totalDeliveredGrossRevenuePoisha,
    totalCashRemittedAndAdvancePoisha,
    totalCourierUnsettledReceivablePoisha,
    totalVendorPendingLiabilityPoisha,
    totalVendorLockedLiabilityPoisha,
    totalVendorAvailableLiabilityPoisha,
    totalVendorPayoutHoldLiabilityPoisha,
    totalVendorPaidDisbursedPoisha,
    grossPlatformCommissionEarnedPoisha,
    totalPromoAndFlashSubsidyPoisha,
    totalOperatingAndAdExpensesPoisha,
    vatOnMarginBps,
    estimatedVatOnMarginPoisha,
    netRetainedPlatformProfitPoisha,
    payoutFeeSchedule,
  };
}

// ============================================================================
// 8. MULTI-SUPPLIER PRODUCT OFFERS & FULFILLMENT GROUP SPLIT ENGINE
// ============================================================================

export function upsertSupplierProductOffer(
  ctx: ActorSecurityContext,
  input: {
    variantId: string;
    vendorId: string;
    internalVendorSku: string;
    supplierCostPoisha: Poisha;
    supplierProfitPoisha: Poisha;
    stockAvailable: number;
    leadTimeDays?: number;
    priorityRank?: number;
  }
): {
  success: boolean;
  errorBn?: string;
  offer?: SupplierProductOfferRecord;
} {
  if (ctx.roleSlug === 'packaging_manager') {
    return {
      success: false,
      errorBn: 'প্যাকেজিং ম্যানেজার সাপ্লায়ার অফার মূল্য তৈরি বা পরিবর্তন করতে পারবেন না।',
    };
  }
  if (ctx.roleSlug === 'vendor' && ctx.vendorId !== input.vendorId) {
    return {
      success: false,
      errorBn: 'ভেন্ডর শুধুমাত্র নিজস্ব প্রতিষ্ঠানের সাপ্লায়ার অফার জমা দিতে পারবেন।',
    };
  }
  if (
    !Number.isInteger(input.supplierCostPoisha) ||
    !Number.isInteger(input.supplierProfitPoisha) ||
    input.supplierCostPoisha < 100 ||
    input.supplierProfitPoisha < 0
  ) {
    return {
      success: false,
      errorBn: 'সাপ্লায়ার কেনা দাম ও লাভ পূর্ণসংখ্যা পয়সায় হতে হবে।',
    };
  }

  const erp = readErpState();
  const p4b = readPhase4BStore();
  const store = readPhase7Store();
  const adminStore = readAdminStore();

  let matchedProduct = erp.products[0];
  let matchedVariant = matchedProduct?.variants[0];
  for (const prod of erp.products) {
    const vr = prod.variants.find((v) => v.variantId === input.variantId);
    if (vr) {
      matchedProduct = prod;
      matchedVariant = vr;
      break;
    }
  }
  if (!matchedProduct || !matchedVariant) {
    return { success: false, errorBn: 'প্রোডাক্ট ভ্যারিয়েন্ট খুঁজে পাওয়া যায়নি।' };
  }

  const vendor = p4b.vendors.find((v) => v.vendorId === input.vendorId);
  if (!vendor) {
    return { success: false, errorBn: 'সাপ্লায়ার প্রোফাইল খুঁজে পাওয়া যায়নি।' };
  }

  const supplierPayablePoisha =
    input.supplierCostPoisha + input.supplierProfitPoisha;
  const salePricePoisha = matchedVariant.salePricePoisha;
  if (supplierPayablePoisha >= salePricePoisha) {
    return {
      success: false,
      errorBn: `সাপ্লায়ার প্রদেয় (${Math.round(supplierPayablePoisha / 100)} টাকা) পণ্যের খুচরা বিক্রয়মূল্যের (${Math.round(salePricePoisha / 100)} টাকা) সমান বা বেশি হতে পারবে না।`,
    };
  }

  const platformMarginPoisha = salePricePoisha - supplierPayablePoisha;
  const offers = store.supplierProductOffers ?? [];
  const existingIdx = offers.findIndex(
    (o) => o.variantId === input.variantId && o.vendorId === input.vendorId
  );

  const record: SupplierProductOfferRecord = {
    offerId:
      existingIdx >= 0
        ? offers[existingIdx]!.offerId
        : `spo-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    productId: matchedProduct.productId,
    variantId: matchedVariant.variantId,
    publicSku: matchedVariant.publicSku,
    productNameBn: matchedProduct.nameBn,
    variantTitleBn: matchedVariant.titleBn,
    vendorId: vendor.vendorId,
    vendorCode: vendor.vendorCode,
    vendorNameBn: vendor.businessNameBn,
    internalVendorSku: input.internalVendorSku.trim().toUpperCase(),
    supplierCostPoisha: input.supplierCostPoisha,
    supplierProfitPoisha: input.supplierProfitPoisha,
    supplierPayablePoisha,
    salePricePoisha,
    platformMarginPoisha,
    stockAvailable: Math.max(0, Math.trunc(input.stockAvailable)),
    leadTimeDays: Math.max(1, Math.trunc(input.leadTimeDays ?? 2)),
    priorityRank: Math.max(1, Math.trunc(input.priorityRank ?? 1)),
    isActive: true,
    updatedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0) {
    offers[existingIdx] = record;
  } else {
    offers.unshift(record);
  }
  store.supplierProductOffers = offers;
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'SUPPLIER_PRODUCT_OFFER_UPSERTED',
    targetType: 'product',
    targetId: record.offerId,
    summaryBn: `${record.vendorNameBn} (${record.vendorCode})-এর জন্য ${record.publicSku} সাপ্লায়ার অফার সংরক্ষিত হয়েছে (প্রদেয়: ৳${Math.round(record.supplierPayablePoisha / 100)}, মার্জিন: ৳${Math.round(record.platformMarginPoisha / 100)})।`,
    metadata: {
      offerId: record.offerId,
      vendorCode: record.vendorCode,
      supplierPayablePoisha: record.supplierPayablePoisha,
      platformMarginPoisha: record.platformMarginPoisha,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, offer: record };
}

export function allocateSupplierOfferForVariant(
  variantId: string,
  requestedQty: number,
  policy: OfferAllocationPolicy = 'priority_rank'
): SupplierProductOfferRecord | null {
  const store = readPhase7Store();
  const candidates = (store.supplierProductOffers ?? []).filter(
    (o) =>
      o.variantId === variantId &&
      o.isActive &&
      o.stockAvailable >= requestedQty
  );
  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    if (policy === 'lowest_payable_highest_margin') {
      if (a.supplierPayablePoisha !== b.supplierPayablePoisha) {
        return a.supplierPayablePoisha - b.supplierPayablePoisha;
      }
      return a.priorityRank - b.priorityRank;
    }
    if (policy === 'highest_stock') {
      if (b.stockAvailable !== a.stockAvailable) {
        return b.stockAvailable - a.stockAvailable;
      }
      return a.priorityRank - b.priorityRank;
    }
    return a.priorityRank - b.priorityRank;
  });

  return sorted[0] ?? null;
}

export function splitOrderIntoVendorFulfillmentGroups(
  ctx: ActorSecurityContext,
  input: {
    orderNo: string;
    allocationPolicy?: OfferAllocationPolicy;
  }
): {
  success: boolean;
  errorBn?: string;
  groups: VendorFulfillmentGroupRecord[];
} {
  const erp = readErpState();
  const p4b = readPhase4BStore();
  const store = readPhase7Store();
  const adminStore = readAdminStore();

  const ord = erp.orders.find(
    (o) => o.orderNo.toUpperCase() === input.orderNo.trim().toUpperCase()
  );
  if (!ord) {
    return {
      success: false,
      errorBn: 'অর্ডার খুঁজে পাওয়া যায়নি।',
      groups: [],
    };
  }

  const policy = input.allocationPolicy ?? 'priority_rank';
  const rawLines = erp.orderLines.filter((l) => l.orderId === ord.id);
  const groupMap = new Map<string, VendorFulfillmentGroupRecord>();

  for (const line of rawLines) {
    const matchedOffer = allocateSupplierOfferForVariant(
      line.variantId,
      line.quantity,
      policy
    );
    const vendorId = matchedOffer?.vendorId ?? line.vendorId;
    const vendorRec = p4b.vendors.find((v) => v.vendorId === vendorId);
    const vendorCode =
      matchedOffer?.vendorCode ?? vendorRec?.vendorCode ?? 'VND-001';
    const vendorNameBn =
      matchedOffer?.vendorNameBn ?? vendorRec?.businessNameBn ?? 'সাপ্লায়ার';
    const internalSku =
      matchedOffer?.internalVendorSku ?? line.internalVendorSku;

    const unitCost =
      matchedOffer?.supplierCostPoisha ?? line.snapSupplierCostPoisha;
    const unitPayable =
      matchedOffer?.supplierPayablePoisha ?? line.snapSupplierPayablePoisha;
    const unitProfit = Math.max(0, unitPayable - unitCost);
    const unitSale = line.snapUnitSalePricePoisha;
    const unitMargin = Math.max(0, unitSale - unitPayable);
    const lineSubtotal = unitSale * line.quantity;

    const existing = groupMap.get(vendorCode) ?? {
      groupId: `vfg-${Date.now()}-${vendorCode}`,
      groupCode: `VFG-${ord.orderNo}-${vendorCode.replace('-', '')}`,
      orderNo: ord.orderNo,
      vendorId,
      vendorCode,
      vendorNameBn,
      allocationPolicyUsed: policy,
      fulfillmentStatus:
        ord.status === 'delivered'
          ? 'delivered'
          : ord.status === 'shipped' || ord.status === 'out_for_delivery'
          ? 'shipped'
          : ord.status === 'packed'
          ? 'packed'
          : 'allocated',
      totalUnits: 0,
      groupSaleSubtotalPoisha: 0,
      groupSupplierCostPoisha: 0,
      groupSupplierProfitPoisha: 0,
      groupSupplierPayablePoisha: 0,
      groupPlatformMarginPoisha: 0,
      lines: [],
      createdAt: new Date().toISOString(),
    };

    existing.totalUnits += line.quantity;
    existing.groupSaleSubtotalPoisha += lineSubtotal;
    existing.groupSupplierCostPoisha += unitCost * line.quantity;
    existing.groupSupplierProfitPoisha += unitProfit * line.quantity;
    existing.groupSupplierPayablePoisha += unitPayable * line.quantity;
    existing.groupPlatformMarginPoisha += unitMargin * line.quantity;
    existing.lines.push({
      variantId: line.variantId,
      publicSku: line.publicSku,
      internalVendorSku: internalSku,
      productNameBn: line.productNameBn,
      variantTitleBn: line.variantTitleBn,
      quantity: line.quantity,
      unitSupplierPayablePoisha: unitPayable,
      unitPlatformMarginPoisha: unitMargin,
      unitSalePricePoisha: unitSale,
      lineSubtotalPoisha: lineSubtotal,
    });

    groupMap.set(vendorCode, existing);
  }

  const createdGroups = Array.from(groupMap.values());
  const otherGroups = (store.fulfillmentGroups ?? []).filter(
    (g) => g.orderNo !== ord.orderNo
  );
  store.fulfillmentGroups = [...createdGroups, ...otherGroups];
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'ORDER_FULFILLMENT_GROUPS_SPLIT',
    targetType: 'order',
    targetId: ord.orderNo,
    summaryBn: `${ord.orderNo} অর্ডারটি "${policy}" নীতিমালায় ${createdGroups.length}টি ভেন্ডর ফুলফিলমেন্ট গ্রুপে বিভাজন করা হয়েছে।`,
    metadata: {
      policy,
      groupsCount: createdGroups.length,
      vendorCodes: createdGroups.map((g) => g.vendorCode),
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    groups: createdGroups,
  };
}

// ============================================================================
// 9. MAKER-CHECKER DOUBLE-ENTRY LEDGER REVERSAL & REFUND EXECUTION
// ============================================================================

export function createLedgerReversalRequest(
  ctx: ActorSecurityContext,
  input: {
    originalLedgerEntryId: string;
    correctedCreditPoisha: Poisha;
    reasonBn: string;
  }
): {
  success: boolean;
  errorBn?: string;
  reversal?: LedgerReversalRequestRecord;
} {
  if (ctx.roleSlug === 'vendor' || ctx.roleSlug === 'packaging_manager') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র অনুমোদিত ফাইন্যান্স/মার্কেটিং বা সুপার অ্যাডমিন লেজার রিভার্সাল প্রস্তাব তৈরি করতে পারবেন।',
    };
  }
  if (
    !Number.isInteger(input.correctedCreditPoisha) ||
    input.correctedCreditPoisha < 0
  ) {
    return {
      success: false,
      errorBn: 'সংশোধিত অংক পূর্ণসংখ্যা পয়সায় (০ বা তদূর্ধ্ব) হতে হবে।',
    };
  }
  if (!input.reasonBn || input.reasonBn.trim().length < 5) {
    return {
      success: false,
      errorBn: 'লেজার রিভার্সালের সুনির্দিষ্ট কারণ উল্লেখ করা বাধ্যতামূলক।',
    };
  }

  const p4b = readPhase4BStore();
  const store = readPhase7Store();
  const adminStore = readAdminStore();

  const orig = p4b.vendorLedger.find(
    (e) => e.id === input.originalLedgerEntryId
  );
  if (!orig) {
    return {
      success: false,
      errorBn: 'মূল লেজার এন্ট্রি খুঁজে পাওয়া যায়নি।',
    };
  }
  // Payout lifecycle movements cannot be altered via ledger reversal (REG-036).
  if (['PAYOUT_HOLD', 'PAYOUT_HOLD_RELEASE', 'PAYOUT_DISBURSED'].includes(orig.entryType)) {
    return {
      success: false,
      errorBn: 'পেআউট হোল্ড বা পরিশোধ এন্ট্রি রিভার্সাল ফর্ম দিয়ে পরিবর্তন করা যাবে না।',
    };
  }
  if (
    (store.ledgerReversals ?? []).some(
      (r) =>
        r.originalLedgerEntryId === orig.id &&
        r.status === 'pending_checker_approval'
    )
  ) {
    return {
      success: false,
      errorBn: 'এই লেজার এন্ট্রির জন্য একটি রিভার্সাল অনুরোধ ইতিমধ্যে অনুমোদনের অপেক্ষায় রয়েছে।',
    };
  }

  const vendor = p4b.vendors.find((v) => v.vendorId === orig.vendorId);
  // Preserve signed effective amount across any prior approved reversals (REG-036).
  const priorApprovedDelta = (store.ledgerReversals ?? [])
    .filter(
      (r) =>
        r.originalLedgerEntryId === orig.id && r.status === 'approved_posted'
    )
    .reduce((sum, r) => sum + (r.correctedCreditPoisha - r.originalAmountPoisha), 0);
  const effectiveOriginalPoisha = orig.amountPoisha + priorApprovedDelta;
  if (input.correctedCreditPoisha === effectiveOriginalPoisha) {
    return {
      success: false,
      errorBn: 'সংশোধিত পরিমাণ বর্তমান কার্যকর লেজার ব্যালেন্সের সমান — ডুপ্লিকেট রিভার্সাল প্রয়োজন নেই।',
    };
  }
  const origAbs = Math.abs(effectiveOriginalPoisha);

  const reversal: LedgerReversalRequestRecord = {
    reversalId: `rev-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    reversalCode: `REV-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${cryptoRandomInt(100, 999)}`,
    originalLedgerEntryId: orig.id,
    vendorId: orig.vendorId,
    vendorCode: orig.vendorCode,
    vendorNameBn: vendor?.businessNameBn ?? 'কনসাইনমেন্ট ভেন্ডর',
    orderNo: orig.orderNo,
    originalAmountPoisha: effectiveOriginalPoisha,
    reversalDebitPoisha: origAbs,
    reversalCreditPoisha: origAbs,
    correctedCreditPoisha: input.correctedCreditPoisha,
    isBalancedDoubleEntry: true,
    reasonBn: input.reasonBn.trim(),
    status: 'pending_checker_approval',
    createdByUsername: ctx.username,
    approvedByUsername: null,
    usedEmergencyOverride: false,
    emergencyOverrideReasonBn: null,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  };

  store.ledgerReversals = [reversal, ...(store.ledgerReversals ?? [])];
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'LEDGER_REVERSAL_REQUEST_CREATED',
    targetType: 'system',
    targetId: reversal.reversalCode,
    summaryBn: `মেকার (@${ctx.username}) কর্তৃক লেজার এন্ট্রি ${orig.id}-এর রিভার্সাল জার্নাল (${reversal.reversalCode}) তৈরি হয়েছে—চেকার অনুমোদনের অপেক্ষায়।`,
    metadata: {
      reversalCode: reversal.reversalCode,
      originalAmountPoisha: origAbs,
      correctedCreditPoisha: input.correctedCreditPoisha,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, reversal };
}

export function resolveLedgerReversalRequest(
  ctx: ActorSecurityContext,
  input: {
    reversalId: string;
    decision: 'approve' | 'reject';
    emergencySelfApprovalOverride?: boolean;
    emergencyOverrideReasonBn?: string;
    totpCode?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  reversal?: LedgerReversalRequestRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন (Checker) লেজার রিভার্সাল ও কারেকশন জার্নাল অনুমোদন করতে পারবেন।',
    };
  }

  const p4b = readPhase4BStore();
  const store = readPhase7Store();

  const rev = (store.ledgerReversals ?? []).find(
    (r) => r.reversalId === input.reversalId
  );
  if (!rev) {
    return {
      success: false,
      errorBn: 'রিভার্সাল অনুরোধ খুঁজে পাওয়া যায়নি।',
    };
  }
  if (rev.status !== 'pending_checker_approval') {
    return {
      success: false,
      errorBn: `এই রিভার্সাল জার্নালটি ইতিমধ্যে (${rev.status}) নিষ্পত্তি হয়েছে।`,
    };
  }

  // Maker-Checker Separation of Duties Rule (case-insensitive + replay-guarded TOTP, REG-036 / BE-001):
  // Creator cannot self-approve unless Super Admin explicitly invokes 2FA Emergency Override with mandatory reason.
  const isSelfApproval =
    rev.createdByUsername.trim().toLowerCase() === ctx.username.trim().toLowerCase();
  if (isSelfApproval && input.decision === 'approve') {
    const totpCheck = verifyAdminActorTotp(ctx.userId, input.totpCode ?? '', {
      enforceReplayGuard: true,
    });
    if (
      ctx.roleSlug !== 'super_admin' ||
      !input.emergencySelfApprovalOverride ||
      !input.emergencyOverrideReasonBn ||
      input.emergencyOverrideReasonBn.trim().length < 5 ||
      !totpCheck.valid
    ) {
      return {
        success: false,
        errorBn:
          totpCheck.reasonBn ??
          'মেকার-চেকার নীতি অনুযায়ী নিজের তৈরি জার্নাল নিজে অনুমোদন করা নিষিদ্ধ। জরুরি ক্ষেত্রে সুপার অ্যাডমিন ৬-ডিজিট RFC 6238 2FA কোড এবং সুনির্দিষ্ট কারণ দিয়ে Emergency Override ব্যবহার করুন।',
      };
    }
    rev.usedEmergencyOverride = true;
    rev.emergencyOverrideReasonBn = input.emergencyOverrideReasonBn.trim();
  }

  // Read adminStore AFTER verifyAdminActorTotp so consumed TOTP step / backup codes are never overwritten (BE-001).
  const adminStore = readAdminStore();

  const nowIso = new Date().toISOString();
  rev.status = input.decision === 'approve' ? 'approved_posted' : 'rejected';
  rev.approvedByUsername = ctx.username;
  rev.resolvedAt = nowIso;

  if (input.decision === 'approve') {
    const origEntry = p4b.vendorLedger.find((e) => e.id === rev.originalLedgerEntryId);
    const targetBucket = origEntry?.escrowBucket ?? 'available';
    const netDiffPoisha = rev.correctedCreditPoisha - rev.originalAmountPoisha;
    if (netDiffPoisha !== 0) {
      p4b.vendorLedger.unshift({
        id: `vle-rev-${Date.now()}`,
        vendorId: rev.vendorId,
        vendorCode: rev.vendorCode,
        orderNo: rev.orderNo,
        orderItemId: origEntry?.orderItemId ?? null,
        // Always post reversal corrections as MANUAL_ADJUSTMENT in the original escrowBucket
        // so positive corrections on pending/locked rows never masquerade as matured earnings.
        entryType: 'MANUAL_ADJUSTMENT',
        escrowBucket: targetBucket,
        amountPoisha: netDiffPoisha,
        deliveredAt: origEntry?.deliveredAt ?? (targetBucket === 'pending' ? null : nowIso),
        maturesAt: targetBucket === 'available' ? nowIso : (origEntry?.maturesAt ?? null),
        descriptionBn: `[${rev.reversalCode}] রিভার্সাল ও কারেকশন জার্নাল পোস্টেড (${rev.reasonBn})।`,
        recordedByUsername: ctx.username,
        createdAt: nowIso,
      });
      writePhase4BStore(p4b);
    }
  }

  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: rev.usedEmergencyOverride
      ? 'MAKER_CHECKER_EMERGENCY_OVERRIDE'
      : `LEDGER_REVERSAL_${rev.status.toUpperCase()}`,
    targetType: 'system',
    targetId: rev.reversalCode,
    summaryBn: `লেজার রিভার্সাল ${rev.reversalCode} "${rev.status}" হিসেবে নিষ্পত্তি হয়েছে (Checker: @${ctx.username})।`,
    metadata: {
      reversalCode: rev.reversalCode,
      usedEmergencyOverride: rev.usedEmergencyOverride,
      emergencyOverrideReasonBn: rev.emergencyOverrideReasonBn,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, reversal: rev };
}

/** A recorded refund is not a provider transfer. Never authorize more than the
 * order's evidenced receipts, or pretend an unposted vendor debit was collected. */
function validateCustomerRefund(
  order: ReturnType<typeof readErpState>['orders'][number],
  input: { refundAmountPoisha: number; vendorClawbackPoisha?: number; refundTrxId: string | null },
  refunds: CustomerRefundExecutionRecord[],
  excludingRefundId?: string,
): { errorBn?: string; collectedPoisha: number } {
  const courier = readPhase4BStore();
  const remittedGross = courier.courierRemittanceLedger
    .filter((entry) => !entry.isStandalone && entry.orderNo === order.orderNo)
    .reduce((sum, entry) => sum + entry.remittedAmountPoisha + entry.courierFeeDeductedPoisha, 0);
  const phase3Transitions =
    readLocalJsonStore<{
      transitionHistory?: Array<{ orderNo: string; toOrderStatus: string; fromOrderStatus: string }>;
    }>(path.join(process.cwd(), '.data', 'erp-phase3-store.json'), {
      optionalArrays: ['transitionHistory'],
    })?.transitionHistory ?? [];
  const wasEverDelivered =
    order.status === 'delivered' ||
    order.paymentStatus === 'remitted' ||
    (courier.manualCourierParcels ?? []).some(
      (parcel) =>
        parcel.orderNo === order.orderNo &&
        (parcel.status === 'delivered' || parcel.status === 'settled')
    ) ||
    (order.status === 'returned' &&
      (courier.returnResolutions.some((res) => res.orderNo === order.orderNo) ||
        phase3Transitions.some(
          (t) =>
            t.orderNo === order.orderNo &&
            (t.toOrderStatus === 'delivered' || t.fromOrderStatus === 'delivered')
        )));
  const collectedPoisha = Math.min(order.totalPayablePoisha,
    order.advancePaidPoisha + Math.max(remittedGross, wasEverDelivered ? order.codCollectablePoisha : 0));
  if (!Number.isSafeInteger(input.refundAmountPoisha) || input.refundAmountPoisha < 100) {
    return { collectedPoisha, errorBn: 'রিফান্ড নিরাপদ পূর্ণসংখ্যা পয়সা এবং কমপক্ষে ১ টাকা হতে হবে।' };
  }
  if ((input.vendorClawbackPoisha ?? 0) !== 0) {
    return { collectedPoisha, errorBn: 'রিফান্ড ফর্ম থেকে ভেন্ডর ক্লব্যাক পোস্ট হয় না। ভেন্ডর লেজারে প্রমাণভিত্তিক সমন্বয় ছাড়া ক্লব্যাক দেওয়া যাবে না।' };
  }
  const reference = (input.refundTrxId ?? '').trim().toUpperCase();
  if (reference.length < 4 || reference.length > 100 ||
      Array.from(reference).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) ||
      refunds.some((refund) => refund.refundId !== excludingRefundId &&
        (refund.refundTrxId ?? '').trim().toUpperCase() === reference)) {
    return { collectedPoisha, errorBn: 'রিফান্ড রেফারেন্স বৈধ ও অনন্য হতে হবে; একই ট্রানজেকশন আবার রেকর্ড করা যাবে না।' };
  }
  const reserved = refunds.filter((refund) => refund.refundId !== excludingRefundId &&
    refund.orderNo === order.orderNo && refund.status !== 'rejected')
    .reduce((sum, refund) => sum + refund.refundAmountPoisha, 0);
  if (!Number.isSafeInteger(collectedPoisha) || collectedPoisha < 0 ||
      input.refundAmountPoisha > collectedPoisha - reserved ||
      (order.paymentStatus === 'refunded' && reserved === 0)) {
    return { collectedPoisha, errorBn: 'আদায়কৃত টাকা থেকে আগের ও অপেক্ষমাণ রিফান্ড বাদ দিয়ে অবশিষ্ট সীমার বেশি রিফান্ড দেওয়া যাবে না।' };
  }
  return { collectedPoisha };
}

export function executeCustomerRefundWorkflow(
  ctx: ActorSecurityContext,
  input: {
    orderNo: string;
    refundChannel: 'bkash_manual' | 'bank_transfer';
    refundAmountPoisha: Poisha;
    vendorClawbackPoisha?: Poisha;
    refundTrxId: string;
    reasonBn: string;
    checkerApprovedByUsername?: string;
    emergencySelfApprovalOverride?: boolean;
    emergencyOverrideReasonBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  refund?: CustomerRefundExecutionRecord;
} {
  if (ctx.roleSlug === 'vendor' || ctx.roleSlug === 'packaging_manager') {
    return {
      success: false,
      errorBn: 'ভেন্ডর বা প্যাকেজিং ম্যানেজার গ্রাহক রিফান্ড অনুমোদন করতে পারবেন না।',
    };
  }
  if (
    !Number.isSafeInteger(input.refundAmountPoisha) ||
    input.refundAmountPoisha < 100
  ) {
    return {
      success: false,
      errorBn: 'রিফান্ডের পরিমাণ কমপক্ষে ১ টাকা (১০০ পয়সা) পূর্ণসংখ্যা হতে হবে।',
    };
  }
  if (!input.refundTrxId || input.refundTrxId.trim().length < 4) {
    return {
      success: false,
      errorBn: 'রিফান্ড ট্রানজেকশন আইডি (TrxID / রেফারেন্স) আবশ্যক।',
    };
  }

  const erp = readErpState();
  const store = readPhase7Store();
  const adminStore = readAdminStore();

  const ord = erp.orders.find(
    (o) => o.orderNo.toUpperCase() === input.orderNo.trim().toUpperCase()
  );
  if (!ord) {
    return { success: false, errorBn: 'অর্ডার খুঁজে পাওয়া যায়নি।' };
  }

  const validation = validateCustomerRefund(ord, input, store.customerRefunds ?? []);
  if (validation.errorBn) return { success: false, errorBn: validation.errorBn };
  const trimmedReason = input.reasonBn?.trim() ?? '';
  if (trimmedReason.length < 5) {
    return { success: false, errorBn: 'রিফান্ডের সুনির্দিষ্ট কারণ (কমপক্ষে ৫ অক্ষর) উল্লেখ করা আবশ্যক।' };
  }
  const clawback = 0;
  const platformSubsidy = Math.max(0, input.refundAmountPoisha - clawback);
  const nowIso = new Date().toISOString();

  // Maker-Checker Separation for Customer Refund (REG-038):
  // Non-super-admin always creates 'pending_approval'. Super-admin with explicit
  // emergencySelfApprovalOverride: false also creates 'pending_approval'; direct
  // super-admin execution requires an audited reason (>= 5 chars) and records override metadata.
  const directSuperAdminSettlement =
    ctx.roleSlug === 'super_admin' && input.emergencySelfApprovalOverride !== false;
  const refund: CustomerRefundExecutionRecord = {
    refundId: `ref-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    refundCode: `REF-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${cryptoRandomInt(100, 999)}`,
    orderNo: ord.orderNo,
    customerName: ord.customerName,
    customerPhone: ord.customerPhone,
    refundChannel: input.refundChannel,
    refundAmountPoisha: input.refundAmountPoisha,
    vendorClawbackPoisha: clawback,
    platformSubsidyPoisha: platformSubsidy,
    refundTrxId: input.refundTrxId.trim().toUpperCase(),
    reasonBn: trimmedReason,
    status: directSuperAdminSettlement ? 'approved_paid' : 'pending_approval',
    requestedByUsername: ctx.username,
    approvedByUsername: directSuperAdminSettlement ? ctx.username : null,
    createdAt: nowIso,
    resolvedAt: directSuperAdminSettlement ? nowIso : null,
  };

  if (refund.status === 'approved_paid') {
    const paidBefore = (store.customerRefunds ?? [])
      .filter((entry) => entry.orderNo === ord.orderNo && entry.status === 'approved_paid')
      .reduce((sum, entry) => sum + entry.refundAmountPoisha, 0);
    if (paidBefore + refund.refundAmountPoisha >= validation.collectedPoisha) {
      ord.paymentStatus = 'refunded';
      writeErpState(erp);
    }
    postCustomerRefundDisbursedJournal({
      refundId: refund.refundId,
      orderNo: ord.orderNo,
      refundAmountPoisha: refund.refundAmountPoisha,
      refundTrxId: refund.refundTrxId ?? refund.refundCode,
      makerUsername: ctx.username,
      checkerUsername: ctx.username,
      reasonBn: input.emergencyOverrideReasonBn?.trim() || trimmedReason,
      selfApprovalOverride: true,
      selfApprovalOverrideReasonBn: input.emergencyOverrideReasonBn?.trim() || trimmedReason,
    });
  }

  store.customerRefunds = [refund, ...(store.customerRefunds ?? [])];
  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'CUSTOMER_REFUND_EXECUTED',
    targetType: 'order',
    targetId: ord.orderNo,
    summaryBn: `${ord.orderNo} অর্ডারের গ্রাহককে ৳${Math.round(refund.refundAmountPoisha / 100)} রিফান্ড (${refund.refundCode}, TrxID: ${refund.refundTrxId}) রেকর্ড করা হয়েছে।`,
    metadata: {
      refundCode: refund.refundCode,
      refundAmountPoisha: refund.refundAmountPoisha,
      refundTrxId: refund.refundTrxId,
      status: refund.status,
      selfApprovalOverride: directSuperAdminSettlement,
      overrideReasonBn: directSuperAdminSettlement
        ? input.emergencyOverrideReasonBn?.trim() || trimmedReason
        : null,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, refund };
}

export function resolveCustomerRefundRequest(
  ctx: ActorSecurityContext,
  input: {
    refundId: string;
    decision: 'approve' | 'reject';
    refundTrxId?: string;
    emergencySelfApprovalOverride?: boolean;
    emergencyOverrideReasonBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  refund?: CustomerRefundExecutionRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন গ্রাহক রিফান্ড চূড়ান্ত অনুমোদন করতে পারেন।',
    };
  }
  const store = readPhase7Store();
  const erp = readErpState();
  const adminStore = readAdminStore();

  const refund = (store.customerRefunds ?? []).find(
    (r) => r.refundId === input.refundId
  );
  if (!refund) {
    return { success: false, errorBn: 'রিফান্ড অনুরোধ খুঁজে পাওয়া যায়নি।' };
  }
  if (refund.status !== 'pending_approval') {
    return {
      success: false,
      errorBn: `এই রিফান্ড অনুরোধ ইতিমধ্যে (${refund.status}) নিষ্পত্তি হয়েছে।`,
    };
  }

  if (input.decision === 'approve') {
    const mcCheck = checkMakerCheckerSeparation({
      makerUsername: refund.requestedByUsername,
      checkerCtx: ctx,
      emergencyOverride: input.emergencySelfApprovalOverride,
      emergencyReasonBn: input.emergencyOverrideReasonBn,
    });
    if (!mcCheck.allowed) {
      return { success: false, errorBn: mcCheck.errorBn };
    }
  }

  const ord = erp.orders.find((order) => order.orderNo === refund.orderNo);
  if (input.decision === 'approve') {
    if (!ord) return { success: false, errorBn: 'অর্ডার খুঁজে পাওয়া যায়নি; রিফান্ড অপরিবর্তিত আছে।' };
    const effectiveTrxId = input.refundTrxId?.trim().toUpperCase() || refund.refundTrxId;
    const validation = validateCustomerRefund(
      ord,
      { ...refund, refundTrxId: effectiveTrxId },
      store.customerRefunds ?? [],
      refund.refundId
    );
    if (validation.errorBn) return { success: false, errorBn: validation.errorBn };
    if (effectiveTrxId) refund.refundTrxId = effectiveTrxId;
    const paidBefore = (store.customerRefunds ?? [])
      .filter((entry) => entry.orderNo === ord.orderNo && entry.status === 'approved_paid')
      .reduce((sum, entry) => sum + entry.refundAmountPoisha, 0);
    if (paidBefore + refund.refundAmountPoisha >= validation.collectedPoisha) {
      ord.paymentStatus = 'refunded';
      writeErpState(erp);
    }
    postCustomerRefundDisbursedJournal({
      refundId: refund.refundId,
      orderNo: ord.orderNo,
      refundAmountPoisha: refund.refundAmountPoisha,
      refundTrxId: refund.refundTrxId ?? refund.refundCode,
      makerUsername: refund.requestedByUsername,
      checkerUsername: ctx.username,
      reasonBn: refund.reasonBn,
      selfApprovalOverride: input.emergencySelfApprovalOverride,
      selfApprovalOverrideReasonBn: input.emergencyOverrideReasonBn,
    });
  }
  const nowIso = new Date().toISOString();
  refund.status = input.decision === 'approve' ? 'approved_paid' : 'rejected';
  refund.approvedByUsername = ctx.username;
  refund.resolvedAt = nowIso;

  writePhase7Store(store);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: `CUSTOMER_REFUND_${refund.status.toUpperCase()}`,
    targetType: 'order',
    targetId: refund.orderNo,
    summaryBn: `রিফান্ড ${refund.refundCode} "${refund.status}" হিসেবে নিষ্পত্তি হয়েছে (Checker: @${ctx.username})।`,
    metadata: {
      refundCode: refund.refundCode,
      decision: input.decision,
    },
  });
  writeAdminStore(adminStore);

  return { success: true, refund };
}

export function getPhase7WorkspaceOverview(
  ctx: ActorSecurityContext
): Phase7WorkspaceOverviewDTO {
  const store = readPhase7Store();
  const isVendor = ctx.roleSlug === 'vendor';
  const flashCampaignsEnabled = getStorefrontConfig(readErpState().siteSettings).flashCampaignsEnabled === true;

  return {
    flashCampaignsEnabled: !isVendor && flashCampaignsEnabled,
    consignmentLots: isVendor
      ? store.consignmentLots.filter((l) => l.vendorId === ctx.vendorId)
      : store.consignmentLots,
    priceProposals: isVendor
      ? store.priceProposals.filter((p) => p.vendorId === ctx.vendorId)
      : store.priceProposals,
    flashCampaigns: isVendor || !flashCampaignsEnabled ? [] : store.flashCampaigns,
    maturityBatches: isVendor ? [] : store.maturityBatches,
    supplierProductOffers: isVendor
      ? (store.supplierProductOffers ?? []).filter(
          (o) => o.vendorId === ctx.vendorId
        )
      : store.supplierProductOffers ?? [],
    fulfillmentGroups: isVendor
      ? (store.fulfillmentGroups ?? []).filter(
          (g) => g.vendorId === ctx.vendorId
        )
      : store.fulfillmentGroups ?? [],
    ledgerReversals: isVendor ? [] : store.ledgerReversals ?? [],
    customerRefunds: isVendor ? [] : store.customerRefunds ?? [],
    executiveAccounting: computeExecutiveAccountingSummary(ctx),
  };
}
