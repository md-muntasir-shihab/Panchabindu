import { getDivisionForDistrict } from '../geo/bd-address-directory';
// src/lib/admin/phase4b-service.ts
// Server-Side Admin ERP Service (Phase 4B):
//   - Module B & O: Native CSS A4 order print engine, Batch Sort, Reprint Counter, & Editable Template
//   - Module C, D & M: District Delivery Rate Table, Courier Adapter (No Fake Success), Pickup Batch + Handover Manifest,
//                      Courier 360 Aging Buckets (0-3/4-7/8-14/15+d), Short-Payment Detector, & Courier Claim Tracker
//   - Module E: Append-Only Vendor Escrow Ledger (Pending -> Locked -> Available), 4-Way Return/Damage Engine,
//               Payout Request/Hold/Approval Flow, Vendor Statement, 15-Question Onboarding, & Contract Closure Audit

import path from 'node:path';
import crypto from 'node:crypto';
import { readLocalJsonStore, writeLocalJsonStore } from '../db/local-json-store';
import { hasDurableRuntimeContext, requirePrintArchive } from '../db/runtime-persistence';
import { cryptoRandomInt } from '../security/secure-id';
import type {
  CourierProvider,
  EscrowBucket,
  OrderStatus,
  PayoutStatus,
  ReturnFaultType,
  VendorLedgerEntryType,
  VendorStatus,
} from '../../types/database.types';
import type {
  LedgerCalculationEntry,
  Poisha,
  VendorEscrowBalance,
} from '../../types/domain';
import {
  assertVendorOwnershipOr404,
  checkMakerCheckerSeparation,
  hasModulePermission,
  isFirstLoginGateCleared,
  type ActorSecurityContext,
} from '../../types/permissions';
import {
  findDuplicateCourierIdentifier,
  getEffectiveDistrictDeliveryRates,
  readErpState,
  writeErpState,
} from '../db/repository';
import { getCustomerPrincipalById } from '../security/crypto-session';
import { cleanCourierIdentifier } from '../validators';
import {
  BD_DISTRICTS,
  getDistrictDeliveryRates,
} from '../geo/bd-geocode';
import { resolveGeoCourierDefaults } from '../geo/bd-courier-geo';
import {
  computeOrderWeightGrams,
  evaluateOrderCourierReadiness,
} from '../courier/bulk-csv-exporter';
import {
  calculateMaturityTimestamp,
  computeVendorEscrowBalance,
  evaluateFourWayReturn,
  validatePayoutRequestEligibility,
} from '../money';
import {
  appendImmutableAuditLog,
  readAdminStore,
  writeAdminStore,
} from './admin-store';
import { deriveNextBestAction } from './order-next-action';
import { queueOrderStatusSmsIfEnabled } from '../notifications/android-sms-order-status';
import {
  getCourierProviderBySlugInternal,
  listCourierProvidersPublic,
} from '../courier/courier-registry-service';
import { computeOrderFinancials } from './order-financials';
import {
  postCourierRemittanceJournal,
  postSupplierSettlementDisbursedJournal,
} from '../finance/phase4-general-ledger-engine';
import { computeVendorBalanceWithPayouts } from '../vendor/vendor-financial-core';
import {
  PDF_LABEL_DEFAULTS,
  PDF_LOCKED_FIELDS,
  PDF_TOGGLEABLE_FIELDS,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  clampFontScale,
  normalizeCustomFields,
  normalizeHexColor,
  normalizeLabelOverrides,
  resolvePdfDesign,
} from '../pdf/design';
import {
  formatBdPostServiceLabel,
  formatOrderStatusBn,
  isFragileOrLiquidItems,
  normalizeBrandNameBn,
  resolveMfsGatewayKey,
} from '../pdf/labels';

// ============================================================================
// 1. INTERFACES & DATA STRUCTURES (PHASE 4B)
// ============================================================================

export interface PrintTemplateConfig {
  defaultMode: 'a4_3part' | 'thermal_4x6';
  part1TitleBn: string;
  part1TitleEn: string;
  part2TitleBn: string;
  part2TitleEn: string;
  part3TitleBn: string;
  part3TitleEn: string;
  part1HeightMm: number;
  part2HeightMm: number;
  part3HeightMm: number;
  checklistItemsBn: string[];
  footerNoteBn: string;
  autoSyncSiteSettings?: boolean;
  overrideSupportPhone?: string;
  overrideSenderNameBn?: string;
  overrideSenderAddressBn?: string;
  returnPolicyBn?: string;
  supportInfoBn?: string;
  defaultParcelTypeBn?: string;
  showCourierDeliveryCharge?: boolean;
  showPart1PaymentRef?: boolean;
  showPart1Policies?: boolean;
  showPart2ParcelType?: boolean;
  showPart3PaymentSubmissions?: boolean;
  showPart3ProfitFormula?: boolean;
  showPart3QcChecklist?: boolean;
  showPart3Confirmation?: boolean;
}

/** Customer-Safe Part 1 (Invoice) & Part 2 (Courier Box Sticker) DTO — ZERO Vendor/Cost Leak! */
export interface CustomerSafeSlipPartDTO {
  orderNo: string;
  invoiceNo?: string;
  createdAt: string;
  senderBrandNameBn: string;
  senderBrandNameEn: string;
  senderSupportPhone: string;
  senderAddressBn?: string;
  senderPostCode?: string;
  customerName: string;
  customerPhone: string;
  recipientPhone?: string;
  customerId?: string | null;
  customerPublicId?: string;
  customerEmail?: string;
  customerAlternatePhone?: string;
  customerMobileCarrier?: string;
  customerTypeBn?: string;
  divisionNameBn?: string;
  postOffice?: string;
  productDiscountPoisha: Poisha;
  couponDiscountPoisha: Poisha;
  additionalChargePoisha: Poisha;
  promoCode?: string | null;
  orderStatusBn?: string;
  districtNameBn: string;
  upazilaNameBn: string;
  streetAddress: string;
  landmark: string;
  postCode?: string;
  recipientCity?: string;
  recipientZone?: string;
  recipientArea?: string;
  totalWeightGrams?: number;
  parcelTypeBn?: string;
  courierServiceTypeBn?: string;
  returnPolicyBn?: string;
  supportInfoBn?: string;
  specialInstruction?: string;
  bdPostServiceType?: string;
  bdPostDeclaredValuePoisha?: Poisha;
  courierProvider: CourierProvider;
  consignmentId: string;
  trackingCode: string;
  trackingUrl: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentReference?: string | null;
  subtotalPoisha: Poisha;
  discountPoisha: Poisha;
  deliveryChargePoisha: Poisha;
  totalPayablePoisha: Poisha;
  advancePaidPoisha: Poisha;
  codCollectablePoisha: Poisha;
  refundAmountPoisha?: Poisha;
  courierDeductionPoisha?: Poisha;
  netPaidPoisha?: Poisha;
  isFragileOrLiquid?: boolean;
  items: Array<{
    productNameBn: string;
    variantTitleBn: string;
    publicSku: string;
    imageUrl: string;
    quantity: number;
    unitSalePricePoisha: Poisha;
    lineSubtotalPoisha: Poisha;
  }>;
}

/** Internal Part 3 (Admin/Accounts & Warehouse Master Copy) — Cost fields stripped for non-Super-Admin roles */
export interface InternalSlipPart3AccountingSummaryDTO {
  grossMerchandiseSubtotalPoisha: Poisha;
  netMerchandiseSalesPoisha?: Poisha;
  promoCode: string | null;
  promoDiscountPoisha: Poisha;
  customerDeliveryChargePoisha: Poisha;
  estimatedActualCourierCostPoisha: Poisha;
  deliverySubsidyPoisha: Poisha;
  packagingMaterialCostPoisha: Poisha;
  totalCustomerPayablePoisha: Poisha;
  advancePaidPoisha: Poisha;
  codCollectablePoisha: Poisha;
  totalSupplierCostPoisha: Poisha;
  totalSupplierProfitPoisha: Poisha;
  totalSupplierPayableEscrowPoisha: Poisha;
  grossPlatformMarginPoisha: Poisha;
  estimatedVatOnMarginPoisha: Poisha;
  actualCourierCostPoisha?: Poisha | null;
  actualNetProfitPoisha?: Poisha | null;
  additionalChargePoisha?: Poisha;
  productDiscountPoisha?: Poisha;
  couponDiscountPoisha?: Poisha;
  discountBorneBy?: 'company' | 'vendor';
  estimatedCodFeePoisha?: Poisha;
  codFeeBp?: number;
  estimatedMfsFeePoisha?: Poisha;
  mfsFeeBp?: number;
  totalEstimatedExpensesPoisha?: Poisha;
  netCashReconciliationPoisha?: Poisha;
  netPlatformRetainedProfitPoisha: Poisha;
  vendorSplitBreakdown: Array<{
    vendorCode: string;
    vendorNameBn: string;
    vendorContactPhone: string;
    payoutMethodBn: string;
    payoutAccountNo: string;
    productLotSummary?: string;
    itemsCount: number;
    totalUnits: number;
    supplierCostPoisha: Poisha;
    supplierProfitPoisha: Poisha;
    supplierPayablePoisha: Poisha;
    platformMarginPoisha: Poisha;
    payoutStatus?: 'Escrow' | 'Unpaid' | 'Paid';
    releaseDueDateIso?: string | null;
    releaseDueDateLabelBn?: string;
    escrowHoldDays?: number;
  }>;
}

export interface InternalSlipPart3DTO {
  orderNo: string;
  createdAt?: string;
  printedAtIso?: string;
  orderStatus?: string;
  orderSource?: string;
  callStatus?: string;
  callAttempts?: number;
  addressQualityScore?: number;
  riskScore?: number;
  paymentVerifiedBy?: string | null;
  fraudRiskTierBn?: string;
  courierProvider?: CourierProvider;
  consignmentId?: string;
  trackingCode?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  manualPaymentTrxId?: string | null;
  paymentSubmissions?: Array<{ trxId: string; provider?: string; amountPoisha: number; status: string; reviewNote?: string | null; submittedAt?: string; reviewedAt?: string | null; reviewedByUsername?: string | null }>;
  customerName?: string;
  customerPhone?: string;
  customerPublicId?: string;
  accountHolderName?: string;
  accountHolderPhone?: string;
  customerFullAddressBn?: string;
  postCode?: string;
  recipientCity?: string;
  recipientZone?: string;
  totalWeightGrams?: number;
  courierReadinessReady?: boolean;
  courierMissingSummaryBn?: string;
  printCount: number;
  isReprintWarning: boolean;
  escrowHoldDays: number;
  estimatedMaturityDaysLabelBn: string;
  internalStaffNote: string;
  checklistItemsBn: string[];
  qcConfirmation?: {
    warehouseStaff?: string | null;
    supplierConfirmed?: boolean;
    packingOfficer?: string | null;
    qcReviewer?: string | null;
    financialReviewer?: string | null;
    verifiedAt?: string | null;
    remarks?: string | null;
  };
  accountingSummary?: InternalSlipPart3AccountingSummaryDTO;
  lines: Array<{
    lineNo?: number;
    vendorId?: string;
    vendorCode: string;
    vendorBusinessName: string;
    vendorContactPhone?: string;
    vendorPayoutMethodBn?: string;
    internalVendorSku: string;
    publicSku: string;
    productNameBn: string;
    variantTitleBn: string;
    weightGrams?: number;
    warehouseBinCode?: string;
    consignmentLotRef?: string;
    quantity: number;
    unitSalePricePoisha?: Poisha;
    lineSaleSubtotalPoisha?: Poisha;
    snapSupplierCostPoisha?: Poisha;
    snapSupplierProfitPoisha?: Poisha;
    snapSupplierPayablePoisha?: Poisha;
    lineSupplierCostTotalPoisha?: Poisha;
    lineSupplierProfitTotalPoisha?: Poisha;
    lineSupplierPayableTotalPoisha?: Poisha;
    snapPlatformMarginPoisha?: Poisha;
    linePlatformMarginTotalPoisha?: Poisha;
    commissionBp?: number;
    allocatedPromoDiscountPoisha?: Poisha;
    lineNetPlatformMarginPoisha?: Poisha;
  }>;
}

export interface PrintAuditEventDTO {
  actionCode: string;
  actorUsername: string;
  actorRole: string;
  createdAt: string;
  printCount?: number;
  copy?: string | null;
  reprintReason?: string | null;
}

export interface OrderPrintSlipBundle {
  orderNo: string;
  printCount: number;
  isReprintWarning: boolean;
  lastPrintedAt: string | null;
  lastPrintedBy: string | null;
  lastPrintedRole: string | null;
  printEvents: PrintAuditEventDTO[];
  customerAndCourierPart: CustomerSafeSlipPartDTO;
  internalPart3: InternalSlipPart3DTO | null;
  part1CourierSlip?: CustomerSafeSlipPartDTO;
  part3InternalAccount?: InternalSlipPart3DTO | null;
}

export interface DistrictRateOverrideRecord {
  districtId: number;
  districtNameBn: string;
  districtNameEn: string;
  base1KgPoisha: Poisha;
  extraPerKgPoisha: Poisha;
  bdPostPerKgPoisha: Poisha;
  isFreeDeliveryDistrict: boolean;
}

export interface PickupBatchRecord {
  batchId: string;
  batchCode: string;
  courierProvider: CourierProvider;
  orderNos: string[];
  totalParcels: number;
  totalCodPoisha: Poisha;
  status: 'ready_for_handover' | 'handed_over';
  riderName: string | null;
  riderPhone: string | null;
  createdByUsername: string;
  createdAt: string;
  handedOverAt: string | null;
}

export type ManualParcelStatus =
  | 'dispatched'
  | 'in_transit'
  | 'delivered'
  | 'returned'
  | 'settled';

export interface ManualCourierParcelRecord {
  parcelId: string;
  isStandalone: boolean;
  orderNo: string | null;
  courierProvider: CourierProvider;
  deliveryMethodBn: string;
  consignmentId: string;
  trackingCode: string;
  districtId: number | null;
  districtNameBn: string;
  upazilaId: number | null;
  upazilaNameBn: string;
  destinationAddressBn: string;
  dispatchedAt: string;
  deliveredAt: string | null;
  returnedAt: string | null;
  collectableCodPoisha: Poisha;
  courierChargePoisha: Poisha;
  riderName: string | null;
  riderPhone: string | null;
  status: ManualParcelStatus;
  proofRef: string | null;
  proofUrl: string | null;
  noteBn: string;
  vendorIds: string[];
  recordedByUsername: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManualCourierProviderAccountSummary {
  provider: CourierProvider;
  providerLabelBn: string;
  providerLabelEn: string;
  totalParcelsSent: number;
  inTransitParcels: number;
  deliveredParcels: number;
  returnedParcels: number;
  settledParcels: number;
  inTransitCodPoisha: Poisha;
  deliveredCollectableCodPoisha: Poisha;
  totalCourierFeesPoisha: Poisha;
  totalAdjustmentsPoisha: Poisha;
  totalReceivedPoisha: Poisha;
  netReceivablePoisha: Poisha;
  overpaymentCreditPoisha?: Poisha;
  shortPaymentTotalPoisha: Poisha;
  openClaimsPoisha: Poisha;
}

export interface ManualCourierAccountsSummary {
  providers: ManualCourierProviderAccountSummary[];
  totals: {
    totalParcelsSent: number;
    inTransitCodPoisha: Poisha;
    deliveredCollectableCodPoisha: Poisha;
    totalCourierFeesPoisha: Poisha;
    totalAdjustmentsPoisha: Poisha;
    totalReceivedPoisha: Poisha;
    netReceivablePoisha: Poisha;
    overpaymentCreditPoisha?: Poisha;
  };
}

export interface CourierRemittanceLedgerRecord {
  id: string;
  settlementRef: string;
  courierProvider: CourierProvider;
  orderNo: string;
  consignmentId: string;
  expectedCodPoisha: Poisha;
  courierFeeDeductedPoisha: Poisha;
  remittedAmountPoisha: Poisha;
  shortPaymentPoisha: Poisha; // > 0 when remitted < expected - fee
  isShortPaymentFlagged: boolean;
  recordedByUsername: string;
  createdAt: string;
  parcelId?: string | null;
  isStandalone?: boolean;
  adjustmentPoisha?: Poisha;
  paymentChannelBn?: string;
  settledAt?: string;
  proofUrl?: string | null;
  noteBn?: string;
}

/** Only individually linked remittances can be attributed to an order. Standalone/batch
 * settlements may cover several parcels even if a legacy record carries an order number. */
export function orderLinkedRemittances(orderNo: string, records: CourierRemittanceLedgerRecord[]): CourierRemittanceLedgerRecord[] {
  const key = orderNo.trim().toUpperCase();
  return records.filter((record) => !record.isStandalone && (record.orderNo ?? '').trim().toUpperCase() === key);
}

/** Conservative order-level reconciliation, not evidence of customer collection. */
export function isOrderRemittanceFullyReconciled(
  expectedCodPoisha: number,
  provider: CourierProvider,
  records: CourierRemittanceLedgerRecord[],
): boolean {
  if (!Number.isSafeInteger(expectedCodPoisha) || expectedCodPoisha <= 0 || records.length === 0) return false;
  if (records.some((r) => r.isStandalone || r.courierProvider !== provider ||
    !r.settlementRef?.trim() || (r.expectedCodPoisha !== 0 && r.expectedCodPoisha !== expectedCodPoisha) || [r.expectedCodPoisha, r.remittedAmountPoisha, r.courierFeeDeductedPoisha, r.adjustmentPoisha ?? 0].some((n) => !Number.isSafeInteger(n) || n < 0))) return false;
  const refs = records.map((r) => r.settlementRef.trim().toUpperCase());
  if (new Set(refs).size !== refs.length || !records.some((r) => r.expectedCodPoisha === expectedCodPoisha)) return false;
  const covered = records.reduce((sum, r) => sum + r.remittedAmountPoisha + r.courierFeeDeductedPoisha + (r.adjustmentPoisha ?? 0), 0);
  return Number.isSafeInteger(covered) && covered === expectedCodPoisha;
}

export type CourierClaimCategory =
  | 'short_payment'
  | 'overcharge'
  | 'damaged'
  | 'lost'
  | 'rto_dispute'
  | 'other';

export interface CourierClaimRecord {
  claimId: string;
  orderNo: string;
  parcelId?: string | null;
  consignmentId: string;
  courierProvider: CourierProvider;
  claimCategory?: CourierClaimCategory;
  claimAmountPoisha: Poisha;
  resolvedAmountPoisha?: Poisha;
  reasonBn: string;
  resolutionNoteBn?: string;
  proofUrl: string;
  status: 'open' | 'under_review' | 'settled' | 'rejected';
  createdAt: string;
  updatedAt?: string;
}

export interface VendorProfileRecord {
  vendorId: string;
  vendorCode: string;
  businessNameBn: string;
  businessNameEn: string;
  ownerNameBn: string;
  contactPhone: string;
  escrowHoldDaysOverride: number | null; // null -> use global hold days
  payoutMethodBn: string;
  payoutAccountNo: string;
  status: VendorStatus;
  onboardingAnswers15: Record<string, string>;
  /** Set when the vendor confirms the admin-entered agreement; required before activation. */
  onboardingApprovedAt?: string | null;
  onboardingApprovedBy?: string | null;
  createdAt: string;
}

export interface ImmutableVendorLedgerRecord extends LedgerCalculationEntry {
  vendorId: string;
  vendorCode: string;
  orderNo: string | null;
  descriptionBn: string;
  recordedByUsername: string;
  createdAt: string;
  referenceNo?: string | null;
  paymentMethodBn?: string | null;
  proofUrl?: string | null;
  noteBn?: string | null;
  eventTimestamp?: string;
  payoutId?: string;
}

export interface VendorPayoutRequestRecord {
  payoutId: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  requestedAmountPoisha: Poisha;
  payoutMethodBn: string;
  payoutAccountNo: string;
  status: PayoutStatus;
  holdLedgerEntryId: string;
  rejectionReasonBn: string | null;
  paymentTrxId: string | null;
  proofUrl: string | null;
  requestedByUsername: string;
  requestedAt: string;
  resolvedAt: string | null;
  feePoisha?: Poisha;
  netPaidPoisha?: Poisha;
  senderAccountNo?: string | null;
  noteBn?: string | null;
  entryType?: 'vendor_request' | 'admin_created' | 'direct_settlement';
}

export interface ReturnResolutionRecord {
  returnId: string;
  orderNo: string;
  vendorId: string;
  faultType: ReturnFaultType;
  quantity: number;
  vendorDebitPoisha: Poisha;
  platformLossPoisha: Poisha;
  courierClaimPoisha: Poisha;
  restockQuantity: number;
  proofUrl: string;
  noteBn: string;
  createdAt: string;
}

export interface Courier360ProviderSummary {
  provider: CourierProvider;
  providerLabelBn: string;
  apiConnected: boolean;
  connectionStatusBadgeBn: string;
  inTransitCount: number;
  inTransitCodPoisha: Poisha;
  deliveredUnsettledCount: number;
  deliveredUnsettledCodPoisha: Poisha;
  settledCount: number;
  settledRemittedPoisha: Poisha;
  shortPaymentTotalPoisha: Poisha;
  openClaimsCount: number;
  openClaimsPoisha: Poisha;
  agingBuckets: {
    days0to3Poisha: Poisha;
    days4to7Poisha: Poisha;
    days8to14Poisha: Poisha;
    days15PlusPoisha: Poisha;
  };
  oldestUnsettledOrderNo: string | null;
  oldestUnsettledDays: number;
}

export interface OrderPackagingRecord {
  orderNo: string;
  status: 'pending' | 'processing' | 'packed' | 'ready_for_dispatch' | 'shipped';
  productCollected: boolean;
  quantityVerified: boolean;
  variantVerified: boolean;
  qualityChecked: boolean;
  accessoriesIncluded: boolean;
  customerNotesChecked: boolean;
  invoiceIncluded: boolean;
  packagingCompleted: boolean;
  finalInspection: boolean;
  packingOfficerUsername?: string | null;
  qcReviewerUsername?: string | null;
  financialReviewerUsername?: string | null;
  noteBn?: string;
  startedAt?: string | null;
  completedAt?: string | null;
  updatedAt: string;
}

export interface PrintSnapshotRecord {
  snapshotId: string;
  orderNo: string;
  version: number;
  copyType: 'full' | 'customer' | 'reprint';
  fileName: string;
  sha256: string;
  snapshotJson: unknown;
  createdByUsername: string;
  createdAt: string;
  /** Id of the immutable audit entry that recorded this print (the live print log). */
  auditLogId?: string;
}

export interface CourierConfigRecord {
  provider: CourierProvider;
  labelBn: string;
  labelEn: string;
  /** `data:image/png;base64,...`, max 64 KB decoded. JSON-safe so the store round-trips it. */
  logoDataUrl?: string;
  /** Must be HTTPS and contain `{tracking}`; the code never interpolates anything else. */
  trackingUrlTemplate?: string;
  serviceTypesBn: string[];
  requiredFieldsBn: string[];
  optionalFieldsBn: string[];
  apiMode: 'none' | 'manual' | 'rest' | 'webhook';
  credentialKeyNames: string[];
  isActive: boolean;
  updatedAt: string;
  updatedByUsername: string;
}

export interface OrderPrintConfig {
  layout: {
    defaultPageSize: 'A4';
    theme: string;
    accentHex: string;
    /** Where the brand logo sits in the Page 1 header band. */
    logoPosition: 'left' | 'center' | 'right' | 'hidden';
    showItemThumbnails: boolean;
    showBusinessHeader: boolean;
    showCustomerInfo: boolean;
    showAddress: boolean;
    showItems: boolean;
    showTotals: boolean;
    showNotes: boolean;
    showPackaging: boolean;
    showSticker: boolean;
  };
  typography: { fontScale: number; boldHeadings: boolean };
  fields: Record<string, { visible: boolean; labelBn?: string; labelEn?: string; required: boolean; lockProtected?: boolean }>;
  packaging: { checklistItemsBn: string[]; statusTransitionsBn: Record<string, string> };
  courier: Record<string, CourierConfigRecord>;
  financial: {
    commissionBpDefault: number;
    vatProvisionBp: number;
    packagingCostPoishaDefault: number;
    courierCodFeeBps?: number;
    mfsFeeBps?: {
      bkash: number;
      nagad: number;
      rocket: number;
    };
    taxFormulaVersion: string;
    netProfitFormulaVersion: string;
    formulaLocked: boolean;
  };
  export: {
    singlePdf: boolean;
    bulkZip: boolean;
    customerCopy: boolean;
    adminFullCopy: boolean;
    reprint: boolean;
    fileNaming: 'pb_YYYYMMDD' | 'orderNo_only';
    expiryHours: number;
  };
}

interface Phase4BPersistentStore {
  printConfig: PrintTemplateConfig;
  districtRateOverrides: Record<number, DistrictRateOverrideRecord>;
  pickupBatches: PickupBatchRecord[];
  courierRemittanceLedger: CourierRemittanceLedgerRecord[];
  courierClaims: CourierClaimRecord[];
  vendors: VendorProfileRecord[];
  vendorLedger: ImmutableVendorLedgerRecord[];
  payoutRequests: VendorPayoutRequestRecord[];
  returnResolutions: ReturnResolutionRecord[];
  printCountsByOrderNo?: Record<string, number>;
  manualCourierParcels?: ManualCourierParcelRecord[];
  /** Admin-controlled per-vendor capability matrix (vendor panel switches). */
  vendorControls?: Record<string, VendorControlEntry>;
  kycDocuments?: VendorKycDocument[];
  supportTickets?: VendorSupportTicket[];
  /** Vendor-filed profile / payout-account / onboarding change requests. */
  vendorRequests?: VendorRequestEntry[] | Record<string, VendorRequestEntry>;
  orderPackagingRecords?: OrderPackagingRecord[];
  printSnapshots?: PrintSnapshotRecord[];
  printSnapshotVersions?: Record<string, number>;
  courierConfigs?: CourierConfigRecord[];
  printConfigV2?: OrderPrintConfig;
}

export interface VendorSupportTicket {
  ticketId: string;
  vendorId: string;
  subject: string;
  status: 'open' | 'closed';
  createdAt: string;
  updatedAt: string;
  messages: Array<{ messageId: string; sender: 'vendor' | 'admin'; text: string; createdAt: string }>;
}

export interface VendorKycDocument {
  documentId: string;
  vendorId: string;
  category: 'identity' | 'business' | 'other';
  storagePath: string;
  status: 'pending_review' | 'approved' | 'rejected';
  uploadedBy: string;
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface VendorControlEntry {
  capabilities: Record<string, boolean | number> | object;
  visibility?: Record<string, boolean> | object;
  restrictionNoteBn?: string;
  updatedAt: string;
  updatedByUsername: string;
}

export interface VendorRequestEntry {
  requestId: string;
  kind: 'profile_update' | 'onboarding_update';
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  payload: Record<string, unknown>;
  status: 'pending_review' | 'approved' | 'rejected';
  requestedByUsername: string;
  createdAt: string;
  reviewedByUsername: string | null;
  reviewedAt: string | null;
  reviewNoteBn: string | null;
}

const PHASE4B_DATA_DIR = path.join(process.cwd(), '.data');
const PHASE4B_DATA_FILE = path.join(
  PHASE4B_DATA_DIR,
  'erp-phase4b-store.json'
);

import { VENDOR_ONBOARDING_15_QUESTIONS } from './vendor-onboarding-questions';

export { VENDOR_ONBOARDING_15_QUESTIONS };

/**
 * Design defaults for the two-page PDF. Locked fields are always visible: they carry the
 * customer identity, the delivery address, the amounts and the courier code. The server
 * rejects a request that tries to hide them.
 */
export const DEFAULT_ORDER_PRINT_CONFIG: OrderPrintConfig = {
  layout: {
    defaultPageSize: 'A4',
    theme: 'premium-minimal',
    accentHex: '#216bdb',
    logoPosition: 'left',
    showItemThumbnails: true,
    showBusinessHeader: true,
    showCustomerInfo: true,
    showAddress: true,
    showItems: true,
    showTotals: true,
    showNotes: true,
    showPackaging: true,
    showSticker: true,
  },
  typography: { fontScale: 1, boldHeadings: true },
  fields: Object.fromEntries([
    ...PDF_TOGGLEABLE_FIELDS.map((field) => [field, { visible: true, required: false }]),
    ...PDF_LOCKED_FIELDS.map((field) => [field, { visible: true, required: true, lockProtected: true }]),
  ]),
  packaging: {
    checklistItemsBn: [
      'পণ্য সংগ্রহ করা হয়েছে',
      'পরিমাণ যাচাই করা হয়েছে',
      'ভ্যারিয়েন্ট যাচাই করা হয়েছে',
      'কোয়ালিটি চেক করা হয়েছে',
      'অ্যাকসেসরিজ অন্তর্ভুক্ত',
      'গ্রাহকের নোট যাচাই করা হয়েছে',
      'ইনভয়েস অন্তর্ভুক্ত',
      'প্যাকেজিং সম্পন্ন',
      'চূড়ান্ত পার্সেল পরিদর্শন',
    ],
    statusTransitionsBn: {
      pending: 'অপেক্ষমাণ',
      processing: 'প্রসেসিং',
      packed: 'প্যাকড',
      ready_for_dispatch: 'ডিসপ্যাচের জন্য প্রস্তুত',
      shipped: 'শিপড',
    },
  },
  courier: {},
  financial: {
    commissionBpDefault: 0,
    vatProvisionBp: 500,
    packagingCostPoishaDefault: 1500,
    courierCodFeeBps: 100,
    mfsFeeBps: { bkash: 185, nagad: 185, rocket: 185 },
    taxFormulaVersion: 'v1',
    netProfitFormulaVersion: 'v1',
    formulaLocked: true,
  },
  export: {
    singlePdf: true,
    bulkZip: true,
    customerCopy: true,
    adminFullCopy: true,
    reprint: true,
    fileNaming: 'pb_YYYYMMDD',
    expiryHours: 24,
  },
};

function getInitialPhase4BStore(): Phase4BPersistentStore {
  const printConfig: PrintTemplateConfig = {
    defaultMode: 'a4_3part',
    part1TitleBn: 'গ্রাহক কপি / Customer Invoice',
    part1TitleEn: 'Customer Invoice',
    part2TitleBn: 'কুরিয়ার বক্স স্টিকার / Courier Box Label',
    part2TitleEn: 'Courier Box Sticker',
    part3TitleBn: 'অভ্যন্তরীণ গুদাম ও অ্যাকাউন্টস কপি',
    part3TitleEn: 'Internal Warehouse & Accounts Copy',
    part1HeightMm: 98,
    part2HeightMm: 98,
    part3HeightMm: 98,
    checklistItemsBn: [
      'পণ্যের রং, সাইজ ও কোয়ালিটি যাচাই',
      'বাবল র‍্যাপ ও ওয়াটারপ্রুফ পলি সংযুক্ত',
      'পণ্যের পরিমাণ যাচাই',
      'পণ্য সঠিকভাবে প্যাকিং',
      'পণ্য ও অর্ডারের তথ্য মিলিয়ে দেখা',
    ],
    footerNoteBn:
      'পণ্য গ্রহণের সময় ডেলিভারি ম্যানের সামনে আনবক্সিং ভিডিও করার অনুরোধ করা হলো।',
    autoSyncSiteSettings: true,
    overrideSupportPhone: '',
    overrideSenderNameBn: '',
    overrideSenderAddressBn: '',
    returnPolicyBn:
      'পণ্য গ্রহণের ৭ দিনের মধ্যে আনবক্সিং ভিডিওসহ রিটার্ন বা এক্সচেঞ্জের আবেদন করা যাবে।',
    supportInfoBn:
      'যেকোনো সহায়তায় আমাদের হেল্পলাইনে কল করুন (সকাল ১০টা – রাত ১০টা)।',
    defaultParcelTypeBn: 'Standard Parcel',
    showCourierDeliveryCharge: true,
    showPart1PaymentRef: true,
    showPart1Policies: true,
    showPart2ParcelType: true,
    showPart3PaymentSubmissions: true,
    showPart3ProfitFormula: true,
    showPart3QcChecklist: true,
    showPart3Confirmation: true,
  };

  // Fully typed seed agreements: the admin filled these in for each founding vendor and the
  // vendor pressed "Approve" before activation, so `onboardingApprovedAt` is set on the record.
  // Demo text is realistic Bengali prose, never the question placeholders. The trade licence,
  // NID and phone numbers below are fictional seed values, not real personal data.
  const rupganjAnswers: Record<string, string> = {
    q1_business_name: 'রূপগঞ্জ উইভার্স; ট্রেড লাইসেন্স TL-2026-04512; মালিকের এনআইডি 1992269000112233।',
    q2_product_category: 'হস্তবোনা শাড়ি ও লুঙ্গি; সম্পূর্ণ নিজস্ব কারখানায় উৎপাদিত, কোনো মধ্যস্বত্বভোগী নেই।',
    q3_consignment_agreement: 'হ্যাঁ, ১৮-দফা কনসাইনমেন্ট নীতিমালা পড়ে বুঝে সম্মত হয়েছি; পণ্য অগ্রিম ছাড়া জমা দিয়ে বিক্রির পর পেমেন্ট মেনে নিচ্ছি।',
    q4_ownership_clause: 'হ্যাঁ, পণ্য বিক্রি না হওয়া পর্যন্ত মালিকানা আমারই থাকবে—এই শর্তে সম্পূর্ণ সম্মত।',
    q5_three_tier_pricing: 'হ্যাঁ, কেনা দামের ওপর নির্ধারিত লাভ যোগ করে প্রদেয় মূল্য নির্ধারণে সম্মত; কমিশন শিটে স্বাক্ষর করেছি।',
    q6_escrow_hold_days: 'হ্যাঁ, ডেলিভারির পর ৭ দিনের রিটার্ন-যাচাই হোল্ড পিরিয়ডে সম্মত।',
    q7_defect_liability: 'হ্যাঁ, উৎপাদনগত ত্রুটি প্রমাণিত হলে লেজার থেকে সমন্বয় করতে সম্মত; আমরা নিজেরাই বানিজ্যিক QC করি।',
    q8_qc_inspection: 'হ্যাঁ, গুদামে ১০০% QC ও ভিডিও রেকর্ডিং প্রক্রিয়ায় সম্মত; প্রতি লটে প্যাকিং ভিডিও সরবরাহ করব।',
    q9_lead_time_days: '৫ কর্মদিবস; জরুরি প্রয়োজনে ৩ দিনে সরবরাহ সম্ভব।',
    q10_packaging_standard: 'হ্যাঁ, প্রতিটি পিসে ভেতরে RGW-SKU ট্যাগ সেলাই করে পাঠাব; বাইরে কোনো নিজস্ব ব্র্যান্ডিং থাকবে না।',
    q11_no_customer_contact: 'হ্যাঁ, পার্সেলে নিজস্ব নাম/ফোন/ভিজিটিং কার্ড না দেওয়ার গোপনীয়তা শর্তে সম্মত।',
    q12_payout_channel: 'বিকাশ মার্চেন্ট ০১৭১১৯০১৯০১।',
    q13_return_pickup: 'অবিক্রিত/সমাপ্ত স্টক নোটিশের ৭ দিনের মধ্যে নিজ খরচে ফেরত নেব।',
    q14_emergency_contact: 'বিকল্প নম্বর ০১৮১১৯০১৯০২; ঠিকানা: রূপগঞ্জ, নারায়ণগঞ্জ।',
    q15_contract_closure_audit: 'হ্যাঁ, সব বকেয়া ও স্টক অডিট নিষ্পত্তি না হলে অ্যাকাউন্ট ক্লোজ হবে না—সম্মত।',
  };

  const leatherAnswers: Record<string, string> = {
    q1_business_name: 'হাজারীবাগ লেদার ক্রাফট; ট্রেড লাইসেন্স TL-2024-09876; মালিকের এনআইডি 1988112200445566।',
    q2_product_category: 'চামড়ার মানিব্যাগ, বেল্ট ও কার্ডহোল্ডার; নিজস্ব কর্মশালায় হস্তনির্মিত।',
    q3_consignment_agreement: 'হ্যাঁ, ১৮-দফা কনসাইনমেন্ট নীতিমালায় সম্মত; বিক্রির পর পেমেন্ট কাঠামো মেনে নিচ্ছি।',
    q4_ownership_clause: 'হ্যাঁ, বিক্রি না হওয়া পর্যন্ত মালিকানা সাপ্লায়ারের—এই শর্তে সম্মত।',
    q5_three_tier_pricing: 'হ্যাঁ, ৩-স্তরের মূল্য নির্ধারণে সম্মত; আলোচিত লাভ ১৮%।',
    q6_escrow_hold_days: 'হ্যাঁ, ৫ দিনের এসক্রো হোল্ড পিরিয়ডে সম্মত।',
    q7_defect_liability: 'হ্যাঁ, ত্রুটিপূর্ণ চামড়া বা সেলাইয়ের জন্য লেজার সমন্বয়ে সম্মত।',
    q8_qc_inspection: 'হ্যাঁ, গুদাম QC ও ভিডিও প্রক্রিয়ায় সম্মত।',
    q9_lead_time_days: '৭ কর্মদিবস।',
    q10_packaging_standard: 'হ্যাঁ, HLC-SKU ট্যাগ সংযুক্ত করে পাঠাব।',
    q11_no_customer_contact: 'হ্যাঁ, গোপনীয়তা শর্তে সম্মত।',
    q12_payout_channel: 'নগদ পার্সোনাল ০১৮১১৯০২৯০২।',
    q13_return_pickup: '১০ দিনের মধ্যে ফেরত নেব।',
    q14_emergency_contact: 'বিকল্প নম্বর ০১৯১১৯০২৯০৩; ঠিকানা: হাজারীবাগ, ঢাকা।',
    q15_contract_closure_audit: 'হ্যাঁ, ক্লোজিং অডিট শর্তে সম্মত।',
  };

  const organicsAnswers: Record<string, string> = {
    q1_business_name: 'সুন্দরবন অর্গানিকস; ট্রেড লাইসেন্স TL-2025-11223; মালিকের এনআইডি 1995334400778899।',
    q2_product_category: 'সুন্দরবনের ফুলের মধু ও খেজুরের গুড়; সরাসরি মৌয়াল/গাছিদের কাছ থেকে সংগ্রহ, নিজস্ব বোতলজাতকরণ।',
    q3_consignment_agreement: 'হ্যাঁ, ১৮-দফা কনসাইনমেন্ট নীতিমালায় সম্মত।',
    q4_ownership_clause: 'হ্যাঁ, মালিকানা শর্তে সম্মত।',
    q5_three_tier_pricing: 'হ্যাঁ, ৩-স্তরের মূল্যে সম্মত; আলোচিত লাভ ১২%।',
    q6_escrow_hold_days: 'হ্যাঁ, ৭ দিনের হোল্ডে সম্মত; মেয়াদ-সংবেদনশীল পণ্যে লট নম্বর দেব।',
    q7_defect_liability: 'হ্যাঁ, ফুটো/নষ্ট প্যাকেজিংয়ে লেজার সমন্বয়ে সম্মত।',
    q8_qc_inspection: 'হ্যাঁ, ১০০% QC ও ভিডিওতে সম্মত।',
    q9_lead_time_days: '৪ কর্মদিবস।',
    q10_packaging_standard: 'হ্যাঁ, SBO-SKU স্টিকার বোতলের গলায় লাগিয়ে পাঠাব।',
    q11_no_customer_contact: 'হ্যাঁ, গোপনীয়তা শর্তে সম্মত।',
    q12_payout_channel: 'সিটি ব্যাংক পিএলসি হিসাব ১৪০২৯৩৮৪৭৫৬।',
    q13_return_pickup: '৭ দিনের মধ্যে ফেরত নেব।',
    q14_emergency_contact: 'বিকল্প নম্বর ০১৬১১৯০৩৯০৪; ঠিকানা: মোংলা, বাগেরহাট।',
    q15_contract_closure_audit: 'হ্যাঁ, ক্লোজিং অডিট শর্তে সম্মত।',
  };

  const vendors: VendorProfileRecord[] = [
    {
      vendorId: '00000000-0000-4000-8000-000000000901',
      vendorCode: 'VND-001',
      businessNameBn: 'রূপগঞ্জ উইভার্স',
      businessNameEn: 'Rupganj Weavers',
      ownerNameBn: 'মুনতাসির শিহাব',
      contactPhone: '01711901901',
      escrowHoldDaysOverride: 7,
      payoutMethodBn: 'বিকাশ মার্চেন্ট',
      payoutAccountNo: '01711901901',
      status: 'active',
      onboardingAnswers15: rupganjAnswers,
      onboardingApprovedAt: '2026-10-16T09:30:00.000Z',
      onboardingApprovedBy: 'usr-vendor-001',
      createdAt: '2026-10-15T00:00:00.000Z',
    },
    {
      vendorId: '00000000-0000-4000-8000-000000000902',
      vendorCode: 'VND-002',
      businessNameBn: 'হাজারীবাগ লেদার ক্রাফট',
      businessNameEn: 'Hazaribagh Leather Craft',
      ownerNameBn: 'মুনতাসির শিহাব',
      contactPhone: '01811902902',
      escrowHoldDaysOverride: 5,
      payoutMethodBn: 'নগদ পার্সোনাল',
      payoutAccountNo: '01811902902',
      status: 'active',
      onboardingAnswers15: leatherAnswers,
      onboardingApprovedAt: '2026-10-19T11:00:00.000Z',
      onboardingApprovedBy: 'usr-vendor-002',
      createdAt: '2026-10-18T00:00:00.000Z',
    },
    {
      vendorId: '00000000-0000-4000-8000-000000000903',
      vendorCode: 'VND-003',
      businessNameBn: 'সুন্দরবন অর্গানিকস',
      businessNameEn: 'Sundarban Organics',
      ownerNameBn: 'মুনতাসির শিহাব',
      contactPhone: '01911903903',
      escrowHoldDaysOverride: 7,
      payoutMethodBn: 'সিটি ব্যাংক পিএলসি',
      payoutAccountNo: '14029384756',
      status: 'active',
      onboardingAnswers15: organicsAnswers,
      onboardingApprovedAt: '2026-10-21T15:45:00.000Z',
      onboardingApprovedBy: 'usr-vendor-003',
      createdAt: '2026-10-20T00:00:00.000Z',
    },
  ];

  // Seed Append-Only Vendor Ledger demonstrating Pending, Locked (countdown), and Available (matured) buckets
  const vendorLedger: ImmutableVendorLedgerRecord[] = [
    {
      id: 'vled-seed-1',
      vendorId: '00000000-0000-4000-8000-000000000901',
      vendorCode: 'VND-001',
      orderItemId: 'item-hist-001',
      orderNo: 'ORD-261025-0091',
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: 400000, // 4,000 BDT matured & withdrawable
      deliveredAt: '2026-10-26T10:00:00.000Z',
      maturesAt: '2026-11-02T10:00:00.000Z',
      descriptionBn: 'অর্ডার ORD-261025-0091 ডেলিভারি ও ৭ দিন হোল্ড পিরিয়ড পূর্ণ হয়েছে।',
      recordedByUsername: 'system_cron',
      createdAt: '2026-11-02T10:05:00.000Z',
    },
    {
      id: 'vled-seed-2',
      vendorId: '00000000-0000-4000-8000-000000000901',
      vendorCode: 'VND-001',
      orderItemId: 'item-hist-002',
      orderNo: 'ORD-261103-0098',
      entryType: 'EARNING_LOCKED',
      escrowBucket: 'locked',
      amountPoisha: 200000, // 2,000 BDT in locked hold period
      deliveredAt: '2026-11-04T12:00:00.000Z',
      maturesAt: '2099-11-11T12:00:00.000Z',
      descriptionBn: 'অর্ডার ORD-261103-0098 ডেলিভারড — ৭ দিনের রিটার্ন হোল্ড পিরিয়ডে লকড।',
      recordedByUsername: 'admin',
      createdAt: '2026-11-04T12:00:00.000Z',
    },
    {
      id: 'vled-seed-3',
      vendorId: '00000000-0000-4000-8000-000000000901',
      vendorCode: 'VND-001',
      orderItemId: 'item-ord-0001',
      orderNo: 'ORD-261106-0001',
      entryType: 'EARNING_PENDING',
      escrowBucket: 'pending',
      amountPoisha: 200000, // 2,000 BDT pending delivery
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: 'অর্ডার ORD-261106-0001 কনফার্মড — ডেলিভারি ও রেমিট্যান্সের অপেক্ষায় পেন্ডিং।',
      recordedByUsername: 'admin',
      createdAt: '2026-11-06T06:30:00.000Z',
    },
    {
      id: 'vled-seed-4',
      vendorId: '00000000-0000-4000-8000-000000000902',
      vendorCode: 'VND-002',
      orderItemId: 'item-ord-0002',
      orderNo: 'ORD-261106-0002',
      entryType: 'EARNING_PENDING',
      escrowBucket: 'pending',
      amountPoisha: 112000, // 1,120 BDT (2 leather wallets * 560 BDT payable)
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: 'অর্ডার ORD-261106-0002 পেন্ডিং কনফার্মেশন — সাপ্লায়ার প্রদেয় স্ন্যাপশট।',
      recordedByUsername: 'admin',
      createdAt: '2026-11-06T07:10:00.000Z',
    },
  ];

  const courierRemittanceLedger: CourierRemittanceLedgerRecord[] = [
    {
      id: 'rem-seed-1',
      settlementRef: 'STF-REM-261102',
      courierProvider: 'steadfast',
      orderNo: 'ORD-261025-0091',
      consignmentId: 'CNS-ORD-261025-0091',
      expectedCodPoisha: 245000,
      courierFeeDeductedPoisha: 7000,
      remittedAmountPoisha: 238000,
      shortPaymentPoisha: 0,
      isShortPaymentFlagged: false,
      recordedByUsername: 'admin',
      createdAt: '2026-11-02T09:00:00.000Z',
    },
  ];

  const courierClaims: CourierClaimRecord[] = [
    {
      claimId: 'CLM-261101-01',
      orderNo: 'ORD-261028-0044',
      consignmentId: 'CNS-ORD-261028-0044',
      courierProvider: 'pathao',
      claimAmountPoisha: 125000, // 1,250 BDT honey jar broken by courier
      reasonBn: 'কুরিয়ার ট্রানজিটে কাঁচের জার ভেঙে যাওয়ায় ৪-মুখী রিটার্ন ইঞ্জিন থেকে ক্লেইম তৈরি।',
      proofUrl: 'https://picsum.photos/seed/claimproof1/400/300',
      status: 'open',
      createdAt: '2026-11-01T14:00:00.000Z',
    },
  ];

  return {
    printConfig,
    printConfigV2: DEFAULT_ORDER_PRINT_CONFIG,
    districtRateOverrides: {},
    pickupBatches: [],
    courierRemittanceLedger,
    courierClaims,
    vendors,
    vendorLedger,
    payoutRequests: [],
    returnResolutions: [],
    manualCourierParcels: [],
  };
}

export function readPhase4BStore(): Phase4BPersistentStore {
  const parsed = readLocalJsonStore<Phase4BPersistentStore>(PHASE4B_DATA_FILE, {
    arrays: ['pickupBatches', 'courierRemittanceLedger', 'courierClaims', 'vendors', 'vendorLedger', 'payoutRequests', 'returnResolutions'],
    objects: ['printConfig', 'districtRateOverrides'],
    optionalObjects: ['printCountsByOrderNo', 'printConfigV2', 'printSnapshotVersions'],
    optionalArrays: ['kycDocuments', 'supportTickets', 'manualCourierParcels', 'orderPackagingRecords', 'printSnapshots', 'courierConfigs'],
    optionalArraysAndObjects: ['vendorControls', 'vendorRequests'],
  });
  if (parsed) {
    return {
      ...parsed,
      printCountsByOrderNo: parsed.printCountsByOrderNo ?? {},
      manualCourierParcels: parsed.manualCourierParcels ?? [],
      vendorControls: (parsed.vendorControls as Record<string, VendorControlEntry>) ?? {},
      vendorRequests: (parsed.vendorRequests as VendorRequestEntry[]) ?? [],
      orderPackagingRecords: parsed.orderPackagingRecords ?? [],
      printSnapshots: parsed.printSnapshots ?? [],
      printSnapshotVersions: parsed.printSnapshotVersions ?? {},
      courierConfigs: parsed.courierConfigs ?? [],
      ...(parsed.printConfigV2 !== undefined ? { printConfigV2: parsed.printConfigV2 } : {}),
    };
  }

  const initial = getInitialPhase4BStore();
  writePhase4BStore(initial);
  return initial;
}

export function writePhase4BStore(store: Phase4BPersistentStore): void {
  writeLocalJsonStore(PHASE4B_DATA_FILE, store);
}

// ============================================================================
// 2. MODULE B & O: A4 ORDER PRINT ENGINE
// ============================================================================

/**
 * Generates Role-Protected Print Slip Bundles for single or batch orders.
 * Enforces Rule A2:
 *   - Part 1 (Customer Invoice) & Part 2 (Courier Sticker) NEVER contain vendor name,
 *     vendor code, internal SKU, buying price, or internal staff notes.
 *   - Courier sender name is ALWAYS the Platform Brand Name.
 *   - Part 3 (Internal Copy) strips buying cost & margin for non-Super-Admin roles.
 */
/** Preserve the customer's details while suppressing repeated address components in internal reports. */
export function formatInternalPrintAddress(parts: Array<string | undefined | null>): string {
  const normalize = (text: string) =>
    text
      .replace(/[\u200B-\u200D\uFEFF]/gu, '')
      .replace(/[০-৯]/gu, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)))
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  const collapseWords = (fragment: string) => {
    const words = fragment.trim().split(/\s+/u).filter(Boolean);
    if (words.length < 2) return fragment.trim();
    const out: string[] = [];
    for (const w of words) {
      const prev = out[out.length - 1];
      if (prev && normalize(prev) === normalize(w)) continue;
      out.push(w);
    }
    return out.join(' ');
  };
  const result: string[] = [];
  const seenNorm: string[] = [];
  const seenCompact = new Set<string>();
  for (const raw of parts) {
    for (const fragment of (raw ?? '').split(/[,،，;|\r\n]+/u)) {
      const part = collapseWords(fragment);
      const key = normalize(part);
      if (!key) continue;
      const compact = key.replace(/\s+/g, '');
      const duplicate =
        (compact.length >= 4 && seenCompact.has(compact)) ||
        seenNorm.some((existing) => ` ${existing} `.includes(` ${key} `));
      if (duplicate) continue;
      result.push(part);
      seenNorm.push(key);
      if (compact.length >= 4) seenCompact.add(compact);
    }
  }
  return result.join(', ');
}

/**
 * Resolves exact integer per-line promo discount allocations for Print Slip Part 3
 * (ADMIN-FIN-01 / REG-008):
 *   1. If `orderDiscountPoisha <= 0`, every line receives 0.
 *   2. If all lines already store valid margin-safe integer `lineDiscountPoisha`
 *      summing to `orderDiscountPoisha` (or to `totalMargin` when capped), use them directly.
 *   3. Otherwise (legacy orders lacking valid per-line discounts), compute an exact
 *      BigInt margin-weighted proportional allocation capped at each line's platform
 *      margin with largest-remainder distribution so sums match with zero float drift.
 */
function resolvePrintLinePromoDiscounts(
  rawLines: ReadonlyArray<{
    quantity: number;
    snapPlatformMarginPoisha: Poisha;
    lineDiscountPoisha?: Poisha;
  }>,
  orderDiscountPoisha: Poisha
): Poisha[] {
  if (rawLines.length === 0) return [];
  const targetDiscount =
    Number.isSafeInteger(orderDiscountPoisha) && orderDiscountPoisha > 0
      ? orderDiscountPoisha
      : 0;
  if (targetDiscount === 0) {
    return rawLines.map(() => 0);
  }

  const lineMargins = rawLines.map((l) =>
    Math.max(0, l.snapPlatformMarginPoisha * l.quantity)
  );
  const totalMargin = lineMargins.reduce((sum, m) => sum + m, 0);

  const hasValidStored = rawLines.every(
    (l, idx) =>
      Number.isSafeInteger(l.lineDiscountPoisha) &&
      (l.lineDiscountPoisha as number) >= 0 &&
      (l.lineDiscountPoisha as number) <= lineMargins[idx]!
  );
  if (hasValidStored) {
    const storedSum = rawLines.reduce(
      (sum, l) => sum + (l.lineDiscountPoisha as number),
      0
    );
    if (
      storedSum === targetDiscount ||
      (targetDiscount > totalMargin && storedSum === totalMargin)
    ) {
      return rawLines.map((l) => l.lineDiscountPoisha as number);
    }
  }

  const effectiveDiscount = Math.min(targetDiscount, totalMargin);
  if (effectiveDiscount <= 0 || totalMargin <= 0) {
    return rawLines.map(() => 0);
  }

  const totalMarginBig = BigInt(totalMargin);
  const effectiveBig = BigInt(effectiveDiscount);
  const parts = lineMargins.map((margin, index) => {
    const numerator = effectiveBig * BigInt(margin);
    const floorShare = Number(numerator / totalMarginBig);
    const remainder = numerator % totalMarginBig;
    return {
      index,
      margin,
      allocated: Math.min(floorShare, margin),
      remainder,
    };
  });

  let remaining =
    effectiveDiscount - parts.reduce((sum, p) => sum + p.allocated, 0);
  if (remaining > 0) {
    const byRemainder = [...parts].sort((a, b) =>
      b.remainder > a.remainder
        ? 1
        : b.remainder < a.remainder
          ? -1
          : b.margin - a.margin || a.index - b.index
    );
    for (const item of byRemainder) {
      if (remaining <= 0) break;
      const headroom = item.margin - item.allocated;
      if (headroom <= 0) continue;
      const add = Math.min(headroom, remaining);
      item.allocated += add;
      remaining -= add;
    }
  }

  const allocated = new Array<Poisha>(rawLines.length).fill(0);
  for (const item of parts) {
    allocated[item.index] = item.allocated;
  }
  return allocated;
}

export function generateOrderPrintSlips(
  ctx: ActorSecurityContext,
  input: {
    orderNos: string[];
    sortBy?: 'order_no' | 'vendor' | 'courier' | 'district' | 'sku';
    recordPrint?: boolean;
    customerCopyOnly?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  printConfig: PrintTemplateConfig;
  slips: OrderPrintSlipBundle[];
} {
  const p4bStore = readPhase4BStore();
  const canGenerateSlips =
    ctx.roleSlug === 'super_admin' ||
    (ctx.roleSlug !== 'vendor' && hasModulePermission(ctx, 'print_engine', 'create'));
  if (!canGenerateSlips) {
    return {
      success: false,
      errorBn: 'প্রিন্ট স্লিপ তৈরি করার অনুমতি এই রোলের নেই।',
      printConfig: p4bStore.printConfig,
      slips: [],
    };
  }
  if (!isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'প্রিন্ট করার আগে প্রথম লগইন সিকিউরিটি গেট সম্পন্ন করুন।',
      printConfig: p4bStore.printConfig,
      slips: [],
    };
  }

  const normalizedOrderNos = Array.from(
    new Set(
      input.orderNos
        .map((n) => n.trim().toUpperCase())
        .filter((n) => n.length > 0 && n.length <= 64)
    )
  );
  if (normalizedOrderNos.length === 0) {
    return {
      success: false,
      errorBn: 'অন্তত একটি বৈধ অর্ডার নম্বর দিন।',
      printConfig: p4bStore.printConfig,
      slips: [],
    };
  }
  if (normalizedOrderNos.length > 100) {
    return {
      success: false,
      errorBn: 'একসাথে সর্বোচ্চ ১০০টি অর্ডার প্রিন্ট করা যাবে।',
      printConfig: p4bStore.printConfig,
      slips: [],
    };
  }

  const isSuperAdmin = ctx.roleSlug === 'super_admin';
  const customerCopyOnly = Boolean(input.customerCopyOnly) && !input.recordPrint;
  const erpState = readErpState();
  const adminStore = customerCopyOnly ? null : readAdminStore();
  const requestedSet = new Set(normalizedOrderNos);

  const matchedOrders = erpState.orders.filter((o) =>
    requestedSet.has(o.orderNo.toUpperCase())
  );

  const bundles: Array<{
    bundle: OrderPrintSlipBundle;
    firstVendorCode: string;
    firstSku: string;
    courier: string;
    district: string;
  }> = [];

  for (const ord of matchedOrders) {
    const rawLines = erpState.orderLines.filter((l) => l.orderId === ord.id);

    // Cross-vendor isolation: if vendor role, verify ownership or throw 404
    if (ctx.roleSlug === 'vendor') {
      const hasOwnLine = rawLines.some((l) => l.vendorId === ctx.vendorId);
      if (!hasOwnLine) {
        assertVendorOwnershipOr404(ctx, 'other-vendor-id');
      }
    }

    const prevPrintCount = Math.max(
      ord.printCount ?? 0,
      p4bStore.printCountsByOrderNo?.[ord.orderNo] ?? 0
    );
    const printCount = prevPrintCount + (input.recordPrint ? 1 : 0);
    if (input.recordPrint) {
      ord.printCount = printCount;
      p4bStore.printCountsByOrderNo = p4bStore.printCountsByOrderNo ?? {};
      p4bStore.printCountsByOrderNo[ord.orderNo] = printCount;
    }

    const meta = adminStore?.orderMeta[ord.orderNo];
    const trackingCode = ord.trackingCode ?? '';
    const consignmentId = ord.consignmentId ?? '';

    const customerSafeItems = rawLines.map((l) => {
      const prod = erpState.products.find((p) => p.productId === l.productId);
      const variant = prod?.variants.find((v) => v.variantId === l.variantId);
      const rawImage = (variant?.imageUrl ?? prod?.images[0] ?? '').trim();
      let safeImageUrl = '';
      if (rawImage && !hasControlChars(rawImage)) {
        if (rawImage.startsWith('/') && !rawImage.startsWith('//')) {
          safeImageUrl = rawImage;
        } else {
          try {
            const parsedUrl = new URL(rawImage);
            if (
              (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') &&
              !parsedUrl.username &&
              !parsedUrl.password
            ) {
              safeImageUrl = parsedUrl.href;
            }
          } catch {
            safeImageUrl = '';
          }
        }
      }
      return {
        productNameBn: l.productNameBn,
        variantTitleBn: l.variantTitleBn,
        publicSku: l.publicSku,
        imageUrl: safeImageUrl,
        quantity: l.quantity,
        unitSalePricePoisha: l.snapUnitSalePricePoisha,
        lineSubtotalPoisha: l.lineSubtotalPoisha,
      };
    });

    const resolvedGeo = resolveGeoCourierDefaults({
      districtId: ord.districtId,
      upazilaId: ord.upazilaId,
      streetAddress: ord.streetAddress,
      landmark: ord.landmark,
      existingPostCode: ord.postCode,
      existingCity: ord.recipientCity,
      existingZone: ord.recipientZone,
      existingArea: ord.recipientArea,
    });
    const postCode = ord.postCode?.trim() || resolvedGeo.postCode;
    const recipientCity =
      ord.recipientCity?.trim() || resolvedGeo.recipientCity;
    const recipientZone =
      ord.recipientZone?.trim() || resolvedGeo.recipientZone;
    const recipientArea =
      ord.recipientArea?.trim() || resolvedGeo.recipientArea;
    const postOffice = ord.postOffice?.trim() || '';
    const totalWeightGrams = computeOrderWeightGrams(
      ord,
      rawLines,
      erpState.products
    );
    const readiness = evaluateOrderCourierReadiness({
      order: {
        ...ord,
        postCode,
        recipientCity,
        recipientZone,
        recipientArea,
        totalWeightGrams,
      },
      orderLines: rawLines,
      products: erpState.products,
      siteSettings: erpState.siteSettings,
    });

    const customerPrincipal = ord.customerId
      ? getCustomerPrincipalById(ord.customerId)
      : ord.customerPublicId
        ? getCustomerPrincipalById(ord.customerPublicId)
        : null;
    const customerProfile = erpState.customerProfiles
      ? (ord.customerId ? erpState.customerProfiles[ord.customerId] : undefined) ??
        Object.values(erpState.customerProfiles).find((p) => p.phone === ord.customerPhone) ??
        null
      : null;
    const tplCfg = p4bStore.printConfig;
    const useSiteSync = tplCfg.autoSyncSiteSettings !== false;
    const syncedSupportPhone = useSiteSync
      ? erpState.siteSettings.supportPhone || erpState.siteSettings.courierSenderPhone || ''
      : tplCfg.overrideSupportPhone?.trim() ||
        erpState.siteSettings.supportPhone ||
        erpState.siteSettings.courierSenderPhone ||
        '';
    const syncedSenderBrandBn = normalizeBrandNameBn(
      (useSiteSync
        ? erpState.siteSettings.brandNameBn || erpState.siteSettings.courierSenderNameBn
        : tplCfg.overrideSenderNameBn?.trim() ||
          erpState.siteSettings.brandNameBn ||
          erpState.siteSettings.courierSenderNameBn) || 'পঞ্চবিন্দু',
    );
    const syncedSenderAddressBn = useSiteSync
      ? erpState.siteSettings.courierSenderAddressBn ||
        erpState.siteSettings.aboutContactPage?.warehouseAddressBn ||
        ''
      : tplCfg.overrideSenderAddressBn?.trim() ||
        erpState.siteSettings.courierSenderAddressBn ||
        erpState.siteSettings.aboutContactPage?.warehouseAddressBn ||
        '';
    const courierLabelFromConfig =
      p4bStore.printConfigV2?.courier?.[ord.courierProvider]?.labelBn?.trim() || '';
    const rawBdPostType = ord.bdPostServiceType || erpState.siteSettings.defaultBdPostServiceType || '';
    const courierServiceTypeBn =
      ord.courierProvider === 'bd_post'
        ? rawBdPostType
          ? formatBdPostServiceLabel(rawBdPostType, 'en')
          : 'Bangladesh Post'
        : courierLabelFromConfig || ord.courierProvider.toUpperCase();
    const customerAndCourierPart: CustomerSafeSlipPartDTO = {
      orderNo: ord.orderNo,
      ...(ord.invoiceNo ? { invoiceNo: ord.invoiceNo } : {}),
      createdAt: ord.createdAt,
      orderStatusBn: formatOrderStatusBn(ord.status),
      senderBrandNameBn: syncedSenderBrandBn,
      senderBrandNameEn: erpState.siteSettings.brandNameEn,
      senderSupportPhone: syncedSupportPhone,
      senderAddressBn: syncedSenderAddressBn,
      senderPostCode: erpState.siteSettings.courierSenderPostCode || '',
      customerId: ord.customerId ?? null,
      ...(ord.customerPublicId ? { customerPublicId: ord.customerPublicId } : {}),
      customerName: ord.customerName,
      customerPhone:
        ctx.roleSlug === 'vendor' && ctx.maskCustomerPiiForVendor
          ? `${ord.customerPhone.slice(0, 3)}****${ord.customerPhone.slice(-3)}`
          : ord.customerPhone,
      ...(ord.recipientPhone &&
      ord.recipientPhone !== ord.customerPhone &&
      !(ctx.roleSlug === 'vendor' && ctx.maskCustomerPiiForVendor)
        ? { recipientPhone: ord.recipientPhone }
        : {}),
      customerEmail: ord.customerEmail ?? undefined,
      customerAlternatePhone: customerProfile?.alternatePhone ?? undefined,
      customerMobileCarrier: customerProfile?.mobileCarrier ?? undefined,
      customerTypeBn: !ord.customerId
        ? 'গেস্ট'
        : erpState.orders.filter((o) => o.customerPhone === ord.customerPhone).length > 1
        ? `রিপিট (${erpState.orders.filter((o) => o.customerPhone === ord.customerPhone).length}টি অর্ডার)`
        : 'রেজিস্টার্ড',
      districtNameBn: ord.districtNameBn,
      upazilaNameBn: ord.upazilaNameBn,
      streetAddress:
        ctx.roleSlug === 'vendor' && ctx.maskCustomerPiiForVendor
          ? '*** (গোপনীয় গ্রাহক ঠিকানা)'
          : ord.streetAddress,
      landmark: ord.landmark,
      postCode,
      divisionNameBn: ord.divisionNameBn || getDivisionForDistrict(ord.districtId)?.name_bn,
      postOffice,
      recipientCity,
      recipientZone,
      recipientArea,
      totalWeightGrams,
      parcelTypeBn:
        ord.courierProvider === 'bd_post' && ord.bdPostServiceType
          ? formatBdPostServiceLabel(ord.bdPostServiceType, 'en')
          : tplCfg.defaultParcelTypeBn?.trim() || 'Standard Parcel',
      courierServiceTypeBn,
      returnPolicyBn:
        tplCfg.returnPolicyBn?.trim() ||
        'পণ্য গ্রহণের ৭ দিনের মধ্যে আনবক্সিং ভিডিওসহ রিটার্ন বা এক্সচেঞ্জের আবেদন করা যাবে।',
      supportInfoBn:
        tplCfg.supportInfoBn?.trim() ||
        (erpState.siteSettings.supportEmail
          ? `হেল্পলাইন: ${syncedSupportPhone} · ইমেইল: ${erpState.siteSettings.supportEmail}`
          : `হেল্পলাইন: ${syncedSupportPhone}`),
      specialInstruction: Array.from(new Set([ord.specialInstruction?.trim(), ord.customerNote?.trim()].filter((value): value is string => Boolean(value)))).join('\n'),
      bdPostServiceType: ord.courierProvider === 'bd_post'
        ? ord.bdPostServiceType || erpState.siteSettings.defaultBdPostServiceType || undefined
        : undefined,
      bdPostDeclaredValuePoisha: ord.courierProvider === 'bd_post'
        ? ord.bdPostDeclaredValuePoisha ?? undefined
        : undefined,
      courierProvider: ord.courierProvider,
      consignmentId,
      trackingCode,
      trackingUrl: ord.secureTrackingToken ? `/order-tracking/${encodeURIComponent(ord.secureTrackingToken)}` : '',
      paymentMethod: ord.paymentMethod,
      paymentStatus: ord.paymentStatus,
      paymentReference: ctx.roleSlug === 'vendor' ? null : ord.manualPaymentTrxId ?? null,
      subtotalPoisha: ord.subtotalPoisha,
      discountPoisha: ord.discountPoisha,
      productDiscountPoisha:
        ord.productDiscountPoisha !== undefined
          ? ord.productDiscountPoisha
          : ord.discountPoisha,
      couponDiscountPoisha: ord.couponDiscountPoisha ?? 0,
      deliveryChargePoisha: ord.deliveryChargePoisha,
      additionalChargePoisha: ord.additionalChargePoisha ?? 0,
      totalPayablePoisha: ord.totalPayablePoisha,
      advancePaidPoisha: ord.advancePaidPoisha,
      codCollectablePoisha: ord.codCollectablePoisha,
      ...(typeof ord.refundAmountPoisha === 'number' && ord.refundAmountPoisha > 0
        ? { refundAmountPoisha: ord.refundAmountPoisha }
        : {}),
      ...(typeof ord.courierDeductionPoisha === 'number' && ord.courierDeductionPoisha > 0
        ? { courierDeductionPoisha: ord.courierDeductionPoisha }
        : {}),
      ...(typeof ord.netPaidPoisha === 'number' &&
      ((ord.refundAmountPoisha ?? 0) > 0 || (ord.courierDeductionPoisha ?? 0) > 0)
        ? { netPaidPoisha: ord.netPaidPoisha }
        : {}),
      promoCode: (ord as { promoCode?: string | null }).promoCode ?? null,
      isFragileOrLiquid: isFragileOrLiquidItems(customerSafeItems),
      items: customerSafeItems,
    };

    const allocatedPromoByIndex = resolvePrintLinePromoDiscounts(rawLines, ord.discountPoisha);
    const internalLines = rawLines
      .map((l, rawIdx) => ({ l, allocatedPromo: allocatedPromoByIndex[rawIdx] ?? 0 }))
      .filter(({ l }) => (ctx.roleSlug === 'vendor' ? l.vendorId === ctx.vendorId : true))
      .map(({ l, allocatedPromo }, idx) => {
        const prod = erpState.products.find((p) => p.productId === l.productId);
        const variant = prod?.variants.find((v) => v.variantId === l.variantId);
        const vendor = p4bStore.vendors.find((v) => v.vendorId === l.vendorId);
        const unitCost = l.snapSupplierCostPoisha;
        const unitPayable = l.snapSupplierPayablePoisha;
        const unitProfit = Math.max(0, unitPayable - unitCost);
        const unitMargin = l.snapPlatformMarginPoisha;
        const unitSale = l.snapUnitSalePricePoisha;
        const lineSaleSubtotal = l.lineSubtotalPoisha;

        const baseLine: InternalSlipPart3DTO['lines'][number] = {
          lineNo: idx + 1,
          vendorId: l.vendorId,
          vendorCode: vendor?.vendorCode ?? prod?.vendorCode ?? 'VND-SYS',
          vendorBusinessName:
            vendor?.businessNameBn ?? prod?.vendorBusinessName ?? 'সাপ্লায়ার',
          vendorContactPhone:
            ctx.roleSlug === 'vendor' ? undefined : vendor?.contactPhone ?? '',
          vendorPayoutMethodBn:
            ctx.roleSlug === 'super_admin' ||
            (ctx.roleSlug === 'vendor' && l.vendorId === ctx.vendorId)
              ? vendor?.payoutMethodBn ?? ''
              : undefined,
          internalVendorSku: l.internalVendorSku,
          publicSku: l.publicSku,
          productNameBn: l.productNameBn,
          variantTitleBn: l.variantTitleBn,
          weightGrams: variant?.weightGrams ?? undefined,
          quantity: l.quantity,
          unitSalePricePoisha: unitSale,
          lineSaleSubtotalPoisha: lineSaleSubtotal,
        };

        // Only Super Admin or the owning Vendor sees Supplier Cost / Profit / Payable on Part 3
        if (ctx.roleSlug === 'super_admin') {
          baseLine.snapSupplierCostPoisha = unitCost;
          baseLine.snapSupplierProfitPoisha = unitProfit;
          baseLine.snapSupplierPayablePoisha = unitPayable;
          baseLine.lineSupplierCostTotalPoisha = unitCost * l.quantity;
          baseLine.lineSupplierProfitTotalPoisha = unitProfit * l.quantity;
          baseLine.lineSupplierPayableTotalPoisha = unitPayable * l.quantity;
          baseLine.snapPlatformMarginPoisha = unitMargin;
          baseLine.linePlatformMarginTotalPoisha = unitMargin * l.quantity;
          baseLine.commissionBp =
            unitSale > 0 ? Math.round((unitMargin * 10000) / unitSale) : 0;
          baseLine.allocatedPromoDiscountPoisha = allocatedPromo;
          baseLine.lineNetPlatformMarginPoisha = Math.max(
            0,
            unitMargin * l.quantity - allocatedPromo
          );
        } else if (ctx.roleSlug === 'vendor' && l.vendorId === ctx.vendorId) {
          baseLine.snapSupplierCostPoisha = unitCost;
          baseLine.snapSupplierProfitPoisha = unitProfit;
          baseLine.snapSupplierPayablePoisha = unitPayable;
          baseLine.lineSupplierCostTotalPoisha = unitCost * l.quantity;
          baseLine.lineSupplierProfitTotalPoisha = unitProfit * l.quantity;
          baseLine.lineSupplierPayableTotalPoisha = unitPayable * l.quantity;
        }

        return baseLine;
      });

    // Build Order-Level Accounting Summary & Multi-Vendor Split exclusively for Super Admin
    let accountingSummary: InternalSlipPart3AccountingSummaryDTO | undefined;
    if (ctx.roleSlug === 'super_admin' && !customerCopyOnly) {
      let totalSupplierCostPoisha = 0;
      let totalSupplierProfitPoisha = 0;
      let totalSupplierPayableEscrowPoisha = 0;
      let grossPlatformMarginPoisha = 0;

      const vendorMap = new Map<
        string,
        InternalSlipPart3AccountingSummaryDTO['vendorSplitBreakdown'][number]
      >();

      for (const l of rawLines) {
        const prod = erpState.products.find((p) => p.productId === l.productId);
        const vendor = p4bStore.vendors.find((v) => v.vendorId === l.vendorId);
        const vCode = vendor?.vendorCode ?? prod?.vendorCode ?? 'VND-SYS';
        const vName =
          vendor?.businessNameBn ?? prod?.vendorBusinessName ?? 'সাপ্লায়ার';
        const unitCost = l.snapSupplierCostPoisha;
        const unitPayable = l.snapSupplierPayablePoisha;
        const unitProfit = Math.max(0, unitPayable - unitCost);
        const unitMargin = l.snapPlatformMarginPoisha;

        const lineCost = unitCost * l.quantity;
        const lineProfit = unitProfit * l.quantity;
        const linePayable = unitPayable * l.quantity;
        const lineMargin = unitMargin * l.quantity;

        totalSupplierCostPoisha += lineCost;
        totalSupplierProfitPoisha += lineProfit;
        totalSupplierPayableEscrowPoisha += linePayable;
        grossPlatformMarginPoisha += lineMargin;

        const lotPieces = [
          `${l.productNameBn} ×${l.quantity}`,
          l.internalVendorSku ? `SKU: ${l.internalVendorSku}` : '',
        ].filter(Boolean);
        const lotSummaryItem = lotPieces.join(' · ');
        const holdDays =
          vendor?.escrowHoldDaysOverride ?? erpState.siteSettings.globalEscrowHoldDays;
        const ledgerEntriesForVendor = (p4bStore.vendorLedger ?? []).filter(
          (entry) =>
            entry.orderNo === ord.orderNo &&
            (entry.vendorCode === vCode || (vendor && entry.vendorId === vendor.vendorId)),
        );
        const hasPaidEntry = ledgerEntriesForVendor.some(
          (entry) => entry.entryType === 'PAYOUT_DISBURSED',
        );
        const hasEscrowEntry = ledgerEntriesForVendor.some(
          (entry) =>
            entry.escrowBucket === 'locked' ||
            entry.entryType === 'EARNING_LOCKED' ||
            entry.entryType === 'EARNING_MATURED',
        );
        const payoutStatus: 'Escrow' | 'Unpaid' | 'Paid' = hasPaidEntry
          ? 'Paid'
          : hasEscrowEntry || Boolean(ord.deliveredAt)
            ? 'Escrow'
            : 'Unpaid';
        const baseDeliveredIso =
          ord.deliveredAt ??
          ledgerEntriesForVendor.find((entry) => entry.deliveredAt)?.deliveredAt ??
          null;
        const existingMaturesIso =
          ledgerEntriesForVendor.find((entry) => entry.maturesAt)?.maturesAt ?? null;
        const releaseDueDateIso =
          existingMaturesIso ??
          (baseDeliveredIso
            ? new Date(Date.parse(baseDeliveredIso) + holdDays * 86400000).toISOString()
            : null);
        const releaseDueDateLabelBn = releaseDueDateIso
          ? new Intl.DateTimeFormat('en-CA', {
              timeZone: 'Asia/Dhaka',
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(new Date(releaseDueDateIso))
          : `ডেলিভারি + ${holdDays} দিন`;

        const existing = vendorMap.get(vCode) ?? {
          vendorCode: vCode,
          vendorNameBn: vName,
          vendorContactPhone: vendor?.contactPhone ?? '',
          payoutMethodBn: vendor?.payoutMethodBn ?? '',
          payoutAccountNo: vendor?.payoutAccountNo ?? '',
          productLotSummary: '',
          itemsCount: 0,
          totalUnits: 0,
          supplierCostPoisha: 0,
          supplierProfitPoisha: 0,
          supplierPayablePoisha: 0,
          platformMarginPoisha: 0,
          payoutStatus,
          releaseDueDateIso,
          releaseDueDateLabelBn,
          escrowHoldDays: holdDays,
        };
        existing.productLotSummary = existing.productLotSummary
          ? `${existing.productLotSummary}; ${lotSummaryItem}`
          : lotSummaryItem;
        existing.itemsCount += 1;
        existing.totalUnits += l.quantity;
        existing.supplierCostPoisha += lineCost;
        existing.supplierProfitPoisha += lineProfit;
        existing.supplierPayablePoisha += linePayable;
        existing.platformMarginPoisha += lineMargin;
        vendorMap.set(vCode, existing);
      }

      const districtRates = getEffectiveDistrictDeliveryRates(
        ord.districtId,
        erpState.siteSettings.bdPostDefaultPerKgPoisha
      );
      const billableKg = Math.max(1, Math.ceil(Math.max(totalWeightGrams ?? 1, 1) / 1000));
      const estimatedActualCourierCostPoisha =
        ord.courierProvider === 'bd_post'
          ? districtRates.bdPostPerKgPoisha * billableKg
          : districtRates.base1KgPoisha + (billableKg - 1) * districtRates.extraPerKgPoisha;

      // A courier's net transfer is not the gross COD collected from the customer.
      // Only recorded, order-linked remittance fees are used here; parcel charges are
      // accruals/estimates and standalone batch remittances cannot be allocated safely.
      const manualRemittances = orderLinkedRemittances(ord.orderNo, p4bStore.courierRemittanceLedger);
      const actualCourierFeePoisha = manualRemittances.length
        ? manualRemittances.reduce((sum, record) => sum + record.courierFeeDeductedPoisha, 0)
        : null;
      const netRemittedPoisha = manualRemittances.reduce((sum, record) => sum + record.remittedAmountPoisha, 0);

      const productDiscountPoisha =
        ord.productDiscountPoisha !== undefined ? ord.productDiscountPoisha : ord.discountPoisha;
      const couponDiscountPoisha = ord.couponDiscountPoisha ?? 0;
      const additionalChargePoisha = ord.additionalChargePoisha ?? 0;

      const courierRegistryRecord =
        (ord.courierSlug ? getCourierProviderBySlugInternal(ord.courierSlug) : null) ??
        getCourierProviderBySlugInternal(ord.courierProvider);
      const courierCodFeeBp =
        courierRegistryRecord && Number.isFinite(courierRegistryRecord.defaultCodFeePercent)
          ? Math.round(courierRegistryRecord.defaultCodFeePercent * 100)
          : p4bStore.printConfigV2?.financial?.courierCodFeeBps ?? 100;
      const mfsGatewayKey = resolveMfsGatewayKey(ord.paymentMethod);
      const mfsFeeRates = p4bStore.printConfigV2?.financial?.mfsFeeBps;
      const mfsFeeBp = mfsGatewayKey
        ? mfsFeeRates?.[mfsGatewayKey] ?? 185
        : 0;
      const mfsAdvancePoisha =
        mfsGatewayKey && ord.advancePaidPoisha > 0 ? ord.advancePaidPoisha : 0;
      const discountBorneBy: 'company' | 'vendor' =
        (ord as { discountBorneBy?: string }).discountBorneBy === 'vendor'
          ? 'vendor'
          : 'company';

      const financial = computeOrderFinancials({
        order: {
          subtotalPoisha: ord.subtotalPoisha,
          productDiscountPoisha,
          couponDiscountPoisha,
          deliveryChargePoisha: ord.deliveryChargePoisha,
          additionalChargePoisha,
          totalPayablePoisha: ord.totalPayablePoisha,
          advancePaidPoisha: ord.advancePaidPoisha,
          codCollectablePoisha: ord.codCollectablePoisha,
        },
        lines: rawLines.map((l, rawIdx) => ({
          quantity: l.quantity,
          supplierCostPoisha: l.snapSupplierCostPoisha,
          supplierPayablePoisha: l.snapSupplierPayablePoisha,
          platformMarginPoisha: l.snapPlatformMarginPoisha,
          unitSalePricePoisha: l.snapUnitSalePricePoisha,
          lineSubtotalPoisha: l.lineSubtotalPoisha,
          promoDiscountPoisha: allocatedPromoByIndex[rawIdx] ?? 0,
        })),
        courier: {
          customerChargePoisha: ord.deliveryChargePoisha,
          estimatedCostPoisha: estimatedActualCourierCostPoisha,
          actualFeePoisha: actualCourierFeePoisha,
          returnChargePoisha: 0,
          additionalChargePoisha: 0,
          codReceivedPoisha: null, // No verified gross customer COD collection source here.
          codSettledPoisha: netRemittedPoisha,
        },
        packagingCostPoisha: erpState.siteSettings.defaultPackagingCostPoisha,
        taxProvisionBp: 500,
        platformExpensePoisha: 0,
        courierCodFeeBp,
        mfsFeeBp,
        mfsAdvancePoisha,
        discountBorneBy,
      });

      accountingSummary = {
        grossMerchandiseSubtotalPoisha: financial.sales.totalProductSalesPoisha,
        netMerchandiseSalesPoisha: financial.sales.netProductSalesPoisha,
        promoCode: (ord as { promoCode?: string | null }).promoCode ?? null,
        promoDiscountPoisha: financial.sales.totalDiscountPoisha,
        customerDeliveryChargePoisha: financial.courier.customerChargePoisha,
        estimatedActualCourierCostPoisha: financial.courier.estimatedCostPoisha,
        actualCourierCostPoisha: financial.courier.actualCostPoisha,
        deliverySubsidyPoisha: financial.courier.deliverySubsidyPoisha,
        packagingMaterialCostPoisha: financial.expenses.packagingCostPoisha,
        totalCustomerPayablePoisha: financial.customer.totalPayablePoisha,
        advancePaidPoisha: financial.customer.advancePaidPoisha,
        codCollectablePoisha: financial.customer.codCollectablePoisha,
        totalSupplierCostPoisha: financial.supplier.totalSupplierCostPoisha,
        totalSupplierProfitPoisha: financial.supplier.totalSupplierProfitPoisha,
        totalSupplierPayableEscrowPoisha: financial.supplier.totalSupplierPayablePoisha,
        grossPlatformMarginPoisha: financial.supplier.totalPlatformMarginPoisha,
        estimatedVatOnMarginPoisha: financial.expenses.taxProvisionPoisha,
        actualNetProfitPoisha: financial.profit.actualNetProfitPoisha,
        additionalChargePoisha,
        productDiscountPoisha,
        couponDiscountPoisha,
        discountBorneBy: financial.sales.discountBorneBy,
        estimatedCodFeePoisha: financial.courier.estimatedCodFeePoisha,
        codFeeBp: financial.courier.codFeeBp,
        estimatedMfsFeePoisha: financial.expenses.mfsFeePoisha,
        mfsFeeBp: financial.expenses.mfsFeeBp,
        totalEstimatedExpensesPoisha: financial.expenses.totalEstimatedExpensesPoisha,
        netCashReconciliationPoisha: financial.profit.netCashReconciliationPoisha,
        netPlatformRetainedProfitPoisha: financial.profit.estimatedNetProfitPoisha,
        vendorSplitBreakdown: Array.from(vendorMap.values()),
      };
    }

    const isReprintWarning = input.recordPrint ? prevPrintCount > 0 : printCount > 0;
    let internalPart3: InternalSlipPart3DTO | null = null;
    if (isSuperAdmin && !customerCopyOnly) {
      const holdDays = erpState.siteSettings.globalEscrowHoldDays;
      const packagingRec = (p4bStore.orderPackagingRecords ?? []).find(
        (rec) => rec.orderNo === ord.orderNo
      );
      internalPart3 = {
        orderNo: ord.orderNo,
        createdAt: ord.createdAt,
        printedAtIso: new Date().toISOString(),
        orderStatus: ord.status,
        orderSource: ord.source,
        callStatus: meta?.callStatus ?? 'pending',
        callAttempts: meta?.callAttempts ?? 0,
        addressQualityScore: ord.addressQualityScore,
        riskScore: ord.riskScore,
        paymentVerifiedBy: (ord as { paymentVerifiedBy?: string | null }).paymentVerifiedBy ?? null,
        fraudRiskTierBn:
          ord.addressQualityScore >= 80
            ? 'নিরাপদ (Low Risk)'
            : ord.addressQualityScore >= 55
            ? 'মাঝারি ঝুঁকি (Medium)'
            : 'উচ্চ ঝুঁকি — যাচাই আবশ্যক',
        courierProvider: ord.courierProvider,
        consignmentId,
        trackingCode,
        paymentMethod: ord.paymentMethod,
        paymentStatus: ord.paymentStatus,
        manualPaymentTrxId: ord.manualPaymentTrxId,
        paymentSubmissions: (erpState.manualBkashSubmissions ?? []).filter((submission) => submission.orderNo === ord.orderNo).map((submission) => ({ trxId: submission.trxId, provider: submission.provider, amountPoisha: submission.submittedAmountPoisha, status: submission.status, reviewNote: submission.reviewNoteBn, submittedAt: submission.submittedAt, reviewedAt: submission.reviewedAt, reviewedByUsername: submission.reviewedByUsername })),
        customerName: ord.customerName,
        customerPhone: ord.customerPhone,
        ...(customerPrincipal?.customerPublicId || ord.customerPublicId || customerProfile?.customerPublicId
          ? {
              customerPublicId:
                customerPrincipal?.customerPublicId ||
                ord.customerPublicId ||
                customerProfile?.customerPublicId,
            }
          : {}),
        ...(customerPrincipal?.fullName || customerProfile?.fullName
          ? { accountHolderName: customerPrincipal?.fullName || customerProfile?.fullName }
          : {}),
        ...(customerPrincipal?.phone || customerProfile?.phone
          ? { accountHolderPhone: customerPrincipal?.phone || customerProfile?.phone }
          : {}),
        customerFullAddressBn: formatInternalPrintAddress([ord.streetAddress, recipientArea, ord.upazilaNameBn, ord.districtNameBn, ord.divisionNameBn, postOffice, postCode, ord.landmark]),
        postCode,
        recipientCity,
        recipientZone,
        totalWeightGrams,
        courierReadinessReady: readiness.isReady,
        courierMissingSummaryBn: readiness.missingFields
          .map((m) => m.labelBn)
          .join(', '),
        printCount,
        isReprintWarning,
        escrowHoldDays: holdDays,
        estimatedMaturityDaysLabelBn: `ডেলিভারির ${holdDays} দিন পর উত্তোলনযোগ্য (Available)`,
        internalStaffNote: meta?.internalStaffNote ?? '',
        checklistItemsBn: p4bStore.printConfig.checklistItemsBn,
        qcConfirmation: {
          warehouseStaff: packagingRec?.packingOfficerUsername ?? null,
          supplierConfirmed: Boolean(packagingRec?.productCollected),
          packingOfficer: packagingRec?.packingOfficerUsername ?? null,
          qcReviewer: packagingRec?.qcReviewerUsername ?? null,
          financialReviewer: packagingRec?.financialReviewerUsername ?? null,
          verifiedAt: packagingRec?.completedAt ?? packagingRec?.updatedAt ?? null,
          remarks: packagingRec?.noteBn ?? meta?.internalStaffNote ?? null,
        },
        accountingSummary,
        lines: internalLines,
      };
    }

    if (input.recordPrint && adminStore) {
      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: prevPrintCount > 0 ? 'ORDER_SLIP_REPRINTED' : 'ORDER_SLIP_PRINTED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারের প্রিন্ট অনুরোধ করা হয়েছে (কাউন্টার: ${printCount})।`,
        metadata: {
          printCount,
          event: 'print_requested',
          scope: isSuperAdmin ? 'full_bundle' : 'customer_courier_only',
        },
      });
    }

    const allowedAuditCodes = new Set(
      isSuperAdmin
        ? [
            'ORDER_SLIP_PRINTED',
            'ORDER_SLIP_REPRINTED',
            'PRINT_CUSTOMER',
            'PRINT_PACKAGING',
            'PRINT_FINANCE',
          ]
        : [
            'ORDER_SLIP_PRINTED',
            'ORDER_SLIP_REPRINTED',
            'PRINT_CUSTOMER',
            'PRINT_PACKAGING',
          ]
    );
    const printEvents: PrintAuditEventDTO[] = adminStore
      ? adminStore.auditLogs
          .filter(
            (log) =>
              log.targetId === ord.orderNo && allowedAuditCodes.has(log.actionCode)
          )
          .slice(0, 10)
          .map((log) => ({
            actionCode: log.actionCode,
            actorUsername: log.actorUsername,
            actorRole: log.actorRole,
            createdAt: log.createdAt,
            printCount:
              typeof log.metadata?.printCount === 'number'
                ? log.metadata.printCount
                : undefined,
            copy:
              typeof log.metadata?.copy === 'string' ? log.metadata.copy : null,
            reprintReason:
              typeof log.metadata?.reprintReason === 'string'
                ? log.metadata.reprintReason
                : null,
          }))
      : [];
    const latestEvent = printEvents[0] ?? null;

    bundles.push({
      bundle: {
        orderNo: ord.orderNo,
        printCount,
        isReprintWarning,
        lastPrintedAt: latestEvent?.createdAt ?? null,
        lastPrintedBy: latestEvent?.actorUsername ?? null,
        lastPrintedRole: latestEvent?.actorRole ?? null,
        printEvents,
        customerAndCourierPart,
        internalPart3,
        part1CourierSlip: customerAndCourierPart,
        part3InternalAccount: internalPart3,
      },
      firstVendorCode: isSuperAdmin ? internalLines[0]?.vendorCode ?? '' : '',
      firstSku: customerSafeItems[0]?.publicSku ?? '',
      courier: ord.courierProvider,
      district: ord.districtNameBn,
    });
  }

  // Sort batch according to user selection (prevent vendor-order side channel for non-super-admin)
  const sortBy =
    !isSuperAdmin && input.sortBy === 'vendor'
      ? 'order_no'
      : input.sortBy ?? 'order_no';
  bundles.sort((a, b) => {
    if (sortBy === 'vendor') {
      return a.firstVendorCode.localeCompare(b.firstVendorCode);
    }
    if (sortBy === 'courier') {
      return a.courier.localeCompare(b.courier);
    }
    if (sortBy === 'district') {
      return a.district.localeCompare(b.district);
    }
    if (sortBy === 'sku') {
      return a.firstSku.localeCompare(b.firstSku);
    }
    return a.bundle.orderNo.localeCompare(b.bundle.orderNo);
  });

  if (input.recordPrint && adminStore) {
    writeErpState(erpState);
    writePhase4BStore(p4bStore);
    writeAdminStore(adminStore);
  }

  return {
    success: true,
    printConfig: p4bStore.printConfig,
    slips: bundles.map((b) => b.bundle),
  };
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code <= 0x1f && code !== 0x09) || code === 0x7f) return true;
  }
  return false;
}

export function updatePrintTemplateConfig(
  ctx: ActorSecurityContext,
  patch: Partial<PrintTemplateConfig>
): {
  success: boolean;
  errorBn?: string;
  printConfig?: PrintTemplateConfig;
} {
  if (ctx.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন প্রিন্ট টেমপ্লেট আপডেট করতে পারবেন।',
    };
  }

  const p4bStore = readPhase4BStore();
  const next: PrintTemplateConfig = { ...p4bStore.printConfig };

  if (patch.defaultMode !== undefined) {
    if (patch.defaultMode !== 'a4_3part') {
      return { success: false, errorBn: 'অবৈধ পেপার মোড।' };
    }
    next.defaultMode = patch.defaultMode;
  }

  const titleFields = [
    'part1TitleBn',
    'part1TitleEn',
    'part2TitleBn',
    'part2TitleEn',
    'part3TitleBn',
    'part3TitleEn',
  ] as const;
  for (const field of titleFields) {
    const raw = patch[field];
    if (raw !== undefined) {
      const cleaned = raw.trim();
      if (cleaned.length < 2 || cleaned.length > 100 || hasControlChars(cleaned)) {
        return {
          success: false,
          errorBn: 'প্রতিটি অংশের শিরোনাম ২ থেকে ১০০ অক্ষরের মধ্যে হতে হবে।',
        };
      }
      next[field] = cleaned;
    }
  }

  const heightFields = ['part1HeightMm', 'part2HeightMm', 'part3HeightMm'] as const;
  for (const field of heightFields) {
    const raw = patch[field];
    if (raw !== undefined) {
      if (!Number.isInteger(raw) || raw < 60 || raw > 120) {
        return {
          success: false,
          errorBn: 'প্রতিটি অংশের উচ্চতা ৬০ থেকে ১২০ মিমি (পূর্ণসংখ্যা) হতে হবে।',
        };
      }
      next[field] = raw;
    }
  }

  if (patch.footerNoteBn !== undefined) {
    const cleaned = patch.footerNoteBn.trim();
    if (cleaned.length > 300 || hasControlChars(cleaned)) {
      return {
        success: false,
        errorBn: 'ফুটার নোট সর্বোচ্চ ৩০০ অক্ষরের মধ্যে হতে হবে।',
      };
    }
    next.footerNoteBn = cleaned;
  }

  if (patch.checklistItemsBn !== undefined) {
    if (!Array.isArray(patch.checklistItemsBn)) {
      return { success: false, errorBn: 'প্যাকিং চেকলিস্ট ফরম্যাট সঠিক নয়।' };
    }
    const cleanedList = patch.checklistItemsBn
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (cleanedList.length > 20) {
      return {
        success: false,
        errorBn: 'প্যাকিং চেকলিস্টে সর্বোচ্চ ২০টি আইটেম রাখা যাবে।',
      };
    }
    if (cleanedList.some((item) => item.length > 160 || hasControlChars(item))) {
      return {
        success: false,
        errorBn: 'চেকলিস্টের প্রতিটি আইটেম সর্বোচ্চ ১৬০ অক্ষরের হতে হবে।',
      };
    }
    next.checklistItemsBn = cleanedList;
  }

  const optionalTextLimits: Array<[keyof PrintTemplateConfig, number, string]> = [
    ['overrideSupportPhone', 40, 'সাপোর্ট নম্বর সর্বোচ্চ ৪০ অক্ষরের মধ্যে হতে হবে।'],
    ['overrideSenderNameBn', 100, 'প্রেরকের নাম সর্বোচ্চ ১০০ অক্ষরের মধ্যে হতে হবে।'],
    ['overrideSenderAddressBn', 240, 'প্রেরকের ঠিকানা সর্বোচ্চ ২৪০ অক্ষরের মধ্যে হতে হবে।'],
    ['returnPolicyBn', 400, 'রিটার্ন/এক্সচেঞ্জ নীতিমালা সর্বোচ্চ ৪০০ অক্ষরের মধ্যে হতে হবে।'],
    ['supportInfoBn', 300, 'সাপোর্ট তথ্য সর্বোচ্চ ৩০০ অক্ষরের মধ্যে হতে হবে।'],
    ['defaultParcelTypeBn', 80, 'পার্সেলের ধরন সর্বোচ্চ ৮০ অক্ষরের মধ্যে হতে হবে।'],
  ];
  for (const [field, maxLen, errorMsg] of optionalTextLimits) {
    const raw = patch[field];
    if (raw !== undefined) {
      if (typeof raw !== 'string') {
        return { success: false, errorBn: errorMsg };
      }
      const cleaned = raw.trim();
      if (cleaned.length > maxLen || hasControlChars(cleaned)) {
        return { success: false, errorBn: errorMsg };
      }
      (next as unknown as Record<string, unknown>)[field] = cleaned;
    }
  }

  const optionalBoolFields = [
    'autoSyncSiteSettings',
    'showCourierDeliveryCharge',
    'showPart1PaymentRef',
    'showPart1Policies',
    'showPart2ParcelType',
    'showPart3PaymentSubmissions',
    'showPart3ProfitFormula',
    'showPart3QcChecklist',
    'showPart3Confirmation',
  ] as const;
  for (const field of optionalBoolFields) {
    const raw = patch[field];
    if (raw !== undefined) {
      next[field] = Boolean(raw);
    }
  }

  p4bStore.printConfig = next;
  writePhase4BStore(p4bStore);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'PRINT_TEMPLATE_UPDATED',
    targetType: 'system',
    targetId: 'print_template_config',
    summaryBn: `প্রিন্ট টেমপ্লেট কনফিগারেশন আপডেট করা হয়েছে (ডিফল্ট: ${next.defaultMode})।`,
    metadata: {
      defaultMode: next.defaultMode,
      partHeightsMm: [next.part1HeightMm, next.part2HeightMm, next.part3HeightMm],
      checklistCount: next.checklistItemsBn.length,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    printConfig: p4bStore.printConfig,
  };
}

// ============================================================================
// 3. MODULE C, D & M: DELIVERY RATES, PICKUP BATCH & COURIER 360
// ============================================================================

export function getAllDistrictDeliveryRatesWithOverrides(): DistrictRateOverrideRecord[] {
  const p4bStore = readPhase4BStore();
  const erpState = readErpState();

  return BD_DISTRICTS.map((d) => {
    const override = p4bStore.districtRateOverrides[d.id];
    if (override) return override;

    const defaults = getDistrictDeliveryRates(
      d.id,
      erpState.siteSettings.bdPostDefaultPerKgPoisha
    );
    return {
      districtId: d.id,
      districtNameBn: d.name_bn,
      districtNameEn: d.name_en,
      base1KgPoisha: defaults.base1KgPoisha,
      extraPerKgPoisha: defaults.extraPerKgPoisha,
      bdPostPerKgPoisha: defaults.bdPostPerKgPoisha,
      isFreeDeliveryDistrict: erpState.siteSettings.globalFreeDelivery,
    };
  });
}

export function upsertDistrictDeliveryRateOverride(
  ctx: ActorSecurityContext,
  input: {
    districtId: number;
    base1KgPoisha: Poisha;
    extraPerKgPoisha: Poisha;
    bdPostPerKgPoisha: Poisha;
    isFreeDeliveryDistrict: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  record?: DistrictRateOverrideRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন জেলাভিত্তিক ডেলিভারি চার্জ পরিবর্তন করতে পারবেন।',
    };
  }

  const district = BD_DISTRICTS.find((d) => d.id === input.districtId);
  if (!district) {
    return { success: false, errorBn: 'জেলা খুঁজে পাওয়া যায়নি।' };
  }

  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();

  const updated: DistrictRateOverrideRecord = {
    districtId: district.id,
    districtNameBn: district.name_bn,
    districtNameEn: district.name_en,
    base1KgPoisha: Math.max(0, Math.round(input.base1KgPoisha)),
    extraPerKgPoisha: Math.max(0, Math.round(input.extraPerKgPoisha)),
    bdPostPerKgPoisha: Math.max(0, Math.round(input.bdPostPerKgPoisha)),
    isFreeDeliveryDistrict: input.isFreeDeliveryDistrict,
  };

  p4bStore.districtRateOverrides[district.id] = updated;

  const erpState = readErpState();
  erpState.siteSettings.districtRateOverrides =
    erpState.siteSettings.districtRateOverrides ?? {};
  erpState.siteSettings.districtRateOverrides[district.id] = {
    base1KgPoisha: updated.base1KgPoisha,
    extraPerKgPoisha: updated.extraPerKgPoisha,
    bdPostPerKgPoisha: updated.bdPostPerKgPoisha,
    isFreeDeliveryDistrict: updated.isFreeDeliveryDistrict,
  };
  writeErpState(erpState);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'DISTRICT_DELIVERY_RATE_UPDATED',
    targetType: 'system',
    targetId: String(district.id),
    summaryBn: `${district.name_bn} জেলার ডেলিভারি রেট আপডেট করা হয়েছে (১ কেজি: ${updated.base1KgPoisha / 100} টাকা)।`,
    metadata: { ...updated },
  });

  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);
  return { success: true, record: updated };
}

export function bulkUpsertDistrictDeliveryRates(
  ctx: ActorSecurityContext,
  input: {
    districtIds: number[];
    resetToDefaults?: boolean;
    base1KgPoisha?: Poisha;
    extraPerKgPoisha?: Poisha;
    bdPostPerKgPoisha?: Poisha;
    isFreeDeliveryDistrict?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  updatedCount?: number;
  districtRates?: DistrictRateOverrideRecord[];
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন বাল্ক জেলা ডেলিভারি চার্জ পরিবর্তন করতে পারবেন।',
    };
  }
  const uniqueIds = Array.from(
    new Set(input.districtIds.filter((id) => Number.isInteger(id) && id >= 1 && id <= 64))
  );
  if (uniqueIds.length === 0) {
    return { success: false, errorBn: 'অন্তত একটি জেলা নির্বাচন করুন।' };
  }

  const p4bStore = readPhase4BStore();
  const erpState = readErpState();
  const adminStore = readAdminStore();
  erpState.siteSettings.districtRateOverrides =
    erpState.siteSettings.districtRateOverrides ?? {};

  let updatedCount = 0;
  for (const districtId of uniqueIds) {
    const district = BD_DISTRICTS.find((d) => d.id === districtId);
    if (!district) continue;

    if (input.resetToDefaults) {
      delete p4bStore.districtRateOverrides[districtId];
      delete erpState.siteSettings.districtRateOverrides[districtId];
      updatedCount += 1;
      continue;
    }

    const existing = p4bStore.districtRateOverrides[districtId];
    const defaults = getDistrictDeliveryRates(
      districtId,
      erpState.siteSettings.bdPostDefaultPerKgPoisha
    );
    const updated: DistrictRateOverrideRecord = {
      districtId: district.id,
      districtNameBn: district.name_bn,
      districtNameEn: district.name_en,
      base1KgPoisha:
        typeof input.base1KgPoisha === 'number'
          ? Math.max(0, Math.round(input.base1KgPoisha))
          : (existing?.base1KgPoisha ?? defaults.base1KgPoisha),
      extraPerKgPoisha:
        typeof input.extraPerKgPoisha === 'number'
          ? Math.max(0, Math.round(input.extraPerKgPoisha))
          : (existing?.extraPerKgPoisha ?? defaults.extraPerKgPoisha),
      bdPostPerKgPoisha:
        typeof input.bdPostPerKgPoisha === 'number'
          ? Math.max(0, Math.round(input.bdPostPerKgPoisha))
          : (existing?.bdPostPerKgPoisha ?? defaults.bdPostPerKgPoisha),
      isFreeDeliveryDistrict:
        typeof input.isFreeDeliveryDistrict === 'boolean'
          ? input.isFreeDeliveryDistrict
          : (existing?.isFreeDeliveryDistrict ?? erpState.siteSettings.globalFreeDelivery),
    };

    p4bStore.districtRateOverrides[districtId] = updated;
    erpState.siteSettings.districtRateOverrides[districtId] = {
      base1KgPoisha: updated.base1KgPoisha,
      extraPerKgPoisha: updated.extraPerKgPoisha,
      bdPostPerKgPoisha: updated.bdPostPerKgPoisha,
      isFreeDeliveryDistrict: updated.isFreeDeliveryDistrict,
    };
    updatedCount += 1;
  }

  writeErpState(erpState);
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: input.resetToDefaults
      ? 'DISTRICT_DELIVERY_RATES_RESET_BULK'
      : 'DISTRICT_DELIVERY_RATES_UPDATED_BULK',
    targetType: 'system',
    targetId: `districts:${uniqueIds.length}`,
    summaryBn: input.resetToDefaults
      ? `${updatedCount}টি জেলার ডেলিভারি রেট সিস্টেম ডিফল্টে রিসেট করা হয়েছে।`
      : `${updatedCount}টি জেলার ডেলিভারি রেট একসাথে আপডেট করা হয়েছে।`,
    metadata: {
      districtIds: uniqueIds,
      resetToDefaults: Boolean(input.resetToDefaults),
      base1KgPoisha: input.base1KgPoisha,
      extraPerKgPoisha: input.extraPerKgPoisha,
      bdPostPerKgPoisha: input.bdPostPerKgPoisha,
      isFreeDeliveryDistrict: input.isFreeDeliveryDistrict,
    },
  });
  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);

  return {
    success: true,
    updatedCount,
    districtRates: getAllDistrictDeliveryRatesWithOverrides(),
  };
}

export function upsertCourierClaim(
  ctx: ActorSecurityContext,
  input: {
    claimId?: string;
    courierProvider: CourierProvider;
    orderNo?: string | null;
    parcelId?: string | null;
    consignmentId?: string;
    claimCategory?: CourierClaimCategory;
    claimAmountPoisha: Poisha;
    resolvedAmountPoisha?: Poisha;
    reasonBn: string;
    resolutionNoteBn?: string;
    proofUrl?: string;
    status?: 'open' | 'under_review' | 'settled' | 'rejected';
  }
): {
  success: boolean;
  errorBn?: string;
  claim?: CourierClaimRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন কুরিয়ার ক্লেইম বা ডিসপিউট রেকর্ড/আপডেট করতে পারবেন।',
    };
  }
  if (!Number.isSafeInteger(input.claimAmountPoisha) || input.claimAmountPoisha <= 0) {
    return {
      success: false,
      errorBn: 'ক্লেইম টাকার পরিমাণ ০-এর বেশি হতে হবে।',
    };
  }
  const trimmedReason = input.reasonBn.trim();
  if (trimmedReason.length < 3) {
    return {
      success: false,
      errorBn: 'ক্লেইমের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।',
    };
  }
  const proofUrl = (input.proofUrl ?? '').trim();
  if (
    proofUrl &&
    !proofUrl.startsWith('https://') &&
    !proofUrl.startsWith('http://') &&
    !proofUrl.startsWith('/')
  ) {
    return {
      success: false,
      errorBn: 'প্রুফ লিংক অবশ্যই https://, http:// অথবা / দিয়ে শুরু হতে হবে।',
    };
  }

  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();
  const nowIso = new Date().toISOString();
  const existingIdx = input.claimId
    ? p4bStore.courierClaims.findIndex((c) => c.claimId === input.claimId)
    : -1;

  const existing = existingIdx >= 0 ? p4bStore.courierClaims[existingIdx] : undefined;
  const nextStatus = input.status ?? existing?.status ?? 'open';
  const resolvedAmount =
    typeof input.resolvedAmountPoisha === 'number' && Number.isSafeInteger(input.resolvedAmountPoisha)
      ? Math.max(0, Math.min(input.claimAmountPoisha, input.resolvedAmountPoisha))
      : existing?.resolvedAmountPoisha ?? (nextStatus === 'settled' ? input.claimAmountPoisha : 0);

  const record: CourierClaimRecord = {
    claimId: existing?.claimId ?? `CLM-${Date.now().toString().slice(-6)}-${cryptoRandomInt(100, 999)}`,
    orderNo: (input.orderNo?.trim() || existing?.orderNo || 'STANDALONE').toUpperCase(),
    parcelId: input.parcelId !== undefined ? input.parcelId : (existing?.parcelId ?? null),
    consignmentId: input.consignmentId?.trim() || existing?.consignmentId || '—',
    courierProvider: input.courierProvider,
    claimCategory: input.claimCategory ?? existing?.claimCategory ?? 'short_payment',
    claimAmountPoisha: input.claimAmountPoisha,
    resolvedAmountPoisha: resolvedAmount,
    reasonBn: trimmedReason,
    resolutionNoteBn: input.resolutionNoteBn?.trim() ?? existing?.resolutionNoteBn ?? '',
    proofUrl,
    status: nextStatus,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  if (existingIdx >= 0) {
    p4bStore.courierClaims[existingIdx] = record;
  } else {
    p4bStore.courierClaims.unshift(record);
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: existing ? 'COURIER_CLAIM_UPDATED' : 'COURIER_CLAIM_CREATED',
    targetType: 'system',
    targetId: record.claimId,
    summaryBn: `${COURIER_PROVIDER_META[record.courierProvider].en} ক্লেইম ${record.claimId} (${record.orderNo}) — ৳${record.claimAmountPoisha / 100}, স্ট্যাটাস: ${record.status}।`,
    metadata: { ...record },
  });

  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);
  return { success: true, claim: record };
}

/**
 * Module C: Groups Packed Orders into a Pickup Batch + Printable Handover Manifest
 */
export function createPickupBatchAndManifest(
  ctx: ActorSecurityContext,
  input: {
    courierProvider: CourierProvider;
    orderNos?: string[];
  }
): {
  success: boolean;
  errorBn?: string;
  batch?: PickupBatchRecord;
} {
  return { success: false, errorBn: 'কুরিয়ার বুকিং ও নিরাপদ ম্যানিফেস্ট সংযোগ চালু নেই; কোনো অর্ডার পরিবর্তন করা হয়নি।' };
}

/**
 * Module C: One-Click Handover Confirmation -> Marks all orders in Batch as "shipped"
 */
export function confirmBatchHandoverShipped(
  ctx: ActorSecurityContext,
  input: {
    batchId: string;
    riderName: string;
    riderPhone: string;
  }
): {
  success: boolean;
  errorBn?: string;
  batch?: PickupBatchRecord;
} {
  return { success: false, errorBn: 'নিরাপদ ব্যাচ হ্যান্ডওভার সংযোগ চালু নেই; কোনো অর্ডার পরিবর্তন করা হয়নি।' };
}

/**
 * Module C, D & E: Records Courier COD Remittance Settlement, Detects Short-Payments,
 * and Promotes Vendor Escrow from Pending -> Locked with Maturity Countdown!
 */
export function recordCourierRemittanceSettlement(
  ctx: ActorSecurityContext,
  input: {
    settlementRef: string;
    courierProvider: CourierProvider;
    items: Array<{
      orderNo: string;
      courierFeeDeductedPoisha: Poisha;
      remittedAmountPoisha: Poisha;
    }>;
  }
): {
  success: boolean;
  errorBn?: string;
  settledCount: number;
  shortPaymentCount: number;
  records: CourierRemittanceLedgerRecord[];
} {
  return { success: false, errorBn: 'প্রমাণভিত্তিক maker-checker ও লেজার রিকনসিলিয়েশন ছাড়া রেমিট্যান্স সেটেলমেন্ট বন্ধ।', settledCount: 0, shortPaymentCount: 0, records: [] };
}

/**
 * Module M: Computes Courier 360 Summary (In-Transit, Unsettled, Aging Buckets 0-3/4-7/8-14/15+d, & Claims)
 */
export function computeCourier360Summary(): Courier360ProviderSummary[] {
  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const nowMs = Date.now();

  const providers: Array<{ provider: CourierProvider; labelBn: string }> = [
    { provider: 'steadfast', labelBn: 'Steadfast Courier' },
    { provider: 'pathao', labelBn: 'Pathao Courier' },
    { provider: 'redx', labelBn: 'RedX Logistics' },
    { provider: 'bd_post', labelBn: 'বাংলাদেশ ডাক বিভাগ (BD Post)' },
    { provider: 'manual', labelBn: 'কাস্টম / ম্যানুয়াল কুরিয়ার (Manual)' },
  ];

  return providers.map(({ provider, labelBn }) => {
    const providerOrders = erpState.orders.filter(
      (o) => o.courierProvider === provider
    );

    // Only orders handed over to courier are in-transit; warehouse 'packed' is excluded (REG-012).
    const inTransitOrders = providerOrders.filter(
      (o) =>
        o.status === 'shipped' ||
        o.status === 'out_for_delivery'
    );
    const unsettledDeliveredOrders = providerOrders.filter(
      (o) => o.status === 'delivered' && o.paymentStatus !== 'remitted'
    );

    const remittances = p4bStore.courierRemittanceLedger.filter(
      (r) => r.courierProvider === provider
    );
    const claims = p4bStore.courierClaims.filter(
      (c) => c.courierProvider === provider && c.status !== 'rejected'
    );

    const agingBuckets = {
      days0to3Poisha: 0,
      days4to7Poisha: 0,
      days8to14Poisha: 0,
      days15PlusPoisha: 0,
    };

    let oldestUnsettledOrderNo: string | null = null;
    let oldestUnsettledDays = 0;

    for (const ord of [...inTransitOrders, ...unsettledDeliveredOrders]) {
      const ageDays = Math.max(
        0,
        Math.floor((nowMs - new Date(ord.createdAt).getTime()) / (24 * 60 * 60 * 1000))
      );
      if (ageDays >= oldestUnsettledDays) {
        oldestUnsettledDays = ageDays;
        oldestUnsettledOrderNo = ord.orderNo;
      }

      if (ageDays <= 3) {
        agingBuckets.days0to3Poisha += ord.codCollectablePoisha;
      } else if (ageDays <= 7) {
        agingBuckets.days4to7Poisha += ord.codCollectablePoisha;
      } else if (ageDays <= 14) {
        agingBuckets.days8to14Poisha += ord.codCollectablePoisha;
      } else {
        agingBuckets.days15PlusPoisha += ord.codCollectablePoisha;
      }
    }

    // Credentials alone do not establish a working courier integration. The
    // live tracking/booking adapters are disabled, so always report honestly.
    return {
      provider,
      providerLabelBn: labelBn,
      apiConnected: false,
      connectionStatusBadgeBn: 'Not integrated — manual reconciliation only',
      inTransitCount: inTransitOrders.length,
      inTransitCodPoisha: inTransitOrders.reduce(
        (s, o) => s + o.codCollectablePoisha,
        0
      ),
      deliveredUnsettledCount: unsettledDeliveredOrders.length,
      // Deduct already-recorded partial order-linked remittances so partial COD is never double-counted (REG-012).
      deliveredUnsettledCodPoisha: unsettledDeliveredOrders.reduce((s, o) => {
        const covered = orderLinkedRemittances(o.orderNo, remittances).reduce(
          (sum, r) => sum + r.remittedAmountPoisha + r.courierFeeDeductedPoisha + (r.adjustmentPoisha ?? 0),
          0
        );
        return s + Math.max(0, o.codCollectablePoisha - covered);
      }, 0),
      settledCount: remittances.length,
      settledRemittedPoisha: remittances.reduce(
        (s, r) => s + r.remittedAmountPoisha,
        0
      ),
      shortPaymentTotalPoisha: remittances.reduce(
        (s, r) => s + r.shortPaymentPoisha,
        0
      ),
      openClaimsCount: claims.length,
      openClaimsPoisha: claims.reduce((s, c) => s + c.claimAmountPoisha, 0),
      agingBuckets,
      oldestUnsettledOrderNo,
      oldestUnsettledDays,
    };
  });
}

/**
 * Automatically records COD collectable and courier delivery fee into Courier Remittance Ledger
 * and promotes vendor escrow earnings upon order delivery or return.
 */
export function autoRecordOrderDeliveredOrReturned(
  ctx: ActorSecurityContext,
  orderNo: string,
  newStatus: OrderStatus,
  nowIso: string = new Date().toISOString()
): {
  success: boolean;
  ledgerRecordAdded: boolean;
  escrowPromoted: boolean;
  messageBn: string;
} {
  return { success: false, ledgerRecordAdded: false, escrowPromoted: false, messageBn: 'ডেলিভারি স্ট্যাটাস থেকে স্বয়ংক্রিয় রেমিট্যান্স বা ভেন্ডর পাওনা তৈরি বন্ধ।' };
}

export { getLiveCourierTrackingUrl } from '@/src/lib/courier/tracking-urls';

/**
 * No provider-backed poller is currently implemented. Fail closed here as well
 * as at the HTTP boundary so future callers cannot accidentally run the old
 * simulated state transitions against real orders or finance records.
 */
export function syncAllCourierTrackingStatuses(_ctx: ActorSecurityContext): {
  success: boolean;
  syncedCount: number;
  updatedCount: number;
  messageBn: string;
  syncedOrders: Array<{
    orderNo: string;
    previousStatus: OrderStatus;
    newStatus: OrderStatus;
    courierProvider: CourierProvider;
    trackingCode: string;
    courierEventBn: string;
  }>;
} {
  return { success: false, syncedCount: 0, updatedCount: 0,
    messageBn: 'কুরিয়ার ট্র্যাকিং সংযোগ চালু নেই; কোনো অর্ডার আপডেট করা হয়নি।', syncedOrders: [] };
}

// ============================================================================
// 4. MODULE E: APPEND-ONLY VENDOR ESCROW LEDGER, 4-WAY RETURN & PAYOUT ENGINE
// ============================================================================

export function getVendorEscrowOverviewForActor(
  ctx: ActorSecurityContext,
  requestedVendorId?: string
): {
  vendors: Array<{
    profile: VendorProfileRecord;
    balance: VendorEscrowBalance;
  }>;
  ledgerEntries: ImmutableVendorLedgerRecord[];
  payoutRequests: VendorPayoutRequestRecord[];
  returnResolutions: ReturnResolutionRecord[];
} {
  const p4bStore = readPhase4BStore();

  if (ctx.roleSlug === 'vendor') {
    if (requestedVendorId && requestedVendorId !== ctx.vendorId) {
      assertVendorOwnershipOr404(ctx, requestedVendorId);
    }
  }

  const visibleVendors = p4bStore.vendors.filter((v) =>
    ctx.roleSlug === 'vendor' ? v.vendorId === ctx.vendorId : true
  );

  const vendorSummaries = visibleVendors.map((profile) => {
    const entriesForVendor = p4bStore.vendorLedger.filter(
      (e) => e.vendorId === profile.vendorId
    );
    const balance = computeVendorBalanceWithPayouts(
      profile.vendorId,
      entriesForVendor,
      p4bStore.payoutRequests
    );
    return { profile, balance };
  });

  const visibleLedger = p4bStore.vendorLedger.filter((e) =>
    ctx.roleSlug === 'vendor' ? e.vendorId === ctx.vendorId : true
  );

  const visiblePayouts = p4bStore.payoutRequests.filter((p) =>
    ctx.roleSlug === 'vendor' ? p.vendorId === ctx.vendorId : true
  );

  const visibleReturns = p4bStore.returnResolutions.filter((r) =>
    ctx.roleSlug === 'vendor' ? r.vendorId === ctx.vendorId : true
  );

  return {
    vendors: vendorSummaries,
    ledgerEntries: visibleLedger,
    payoutRequests: visiblePayouts,
    returnResolutions: visibleReturns,
  };
}

/**
 * Module E: Four-Way Damage & Return Engine
 *   1. WAREHOUSE_PACKAGING_FAULT -> Supplier keeps 100% payable; Platform absorbs loss
 *   2. SUPPLIER_DEFECT -> Deducts from supplier (Hold-period reversal or Post-payout clawback)
 *   3. CUSTOMER_INTACT_RETURN -> Restocks inventory & reverses supplier earning
 *   4. COURIER_NEGLIGENCE -> Supplier keeps 100% payable; creates Courier Claim
 */
export function processFourWayOrderReturn(
  ctx: ActorSecurityContext,
  input: {
    orderNo: string;
    faultType: ReturnFaultType;
    proofUrl: string;
    noteBn: string;
    wasAlreadyPaidOut?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  resolution?: ReturnResolutionRecord;
} {
  return { success: false, errorBn: 'এই পুরোনো রিটার্ন প্রক্রিয়ায় একাধিক পণ্য ও হিসাব নিরাপদে যাচাই হয় না; কার্যক্রম বন্ধ।' };
}

/**
 * Module E: Vendor Payout Request Flow (Only from Available Balance >= Min Threshold; Immediately Holds Funds)
 */
export function requestVendorPayout(
  ctx: ActorSecurityContext,
  input: {
    vendorId: string;
    requestedAmountPoisha: Poisha;
    payoutMethodBn?: string;
    payoutAccountNo?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  payout?: VendorPayoutRequestRecord;
} {
  if (ctx.roleSlug === 'vendor' && input.vendorId !== ctx.vendorId) {
    assertVendorOwnershipOr404(ctx, input.vendorId);
  }

  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();

  const vendor = p4bStore.vendors.find((v) => v.vendorId === input.vendorId);
  if (!vendor) {
    return { success: false, errorBn: 'ভেন্ডর খুঁজে পাওয়া যায়নি।' };
  }

  const vendorEntries = p4bStore.vendorLedger.filter(
    (e) => e.vendorId === vendor.vendorId
  );
  const balance = computeVendorEscrowBalance(vendor.vendorId, vendorEntries);

  const eligibility = validatePayoutRequestEligibility({
    requestedAmountPoisha: input.requestedAmountPoisha,
    withdrawablePoisha: balance.withdrawablePoisha,
    minPayoutPoisha: erpState.siteSettings.minPayoutRequestPoisha,
  });

  if (!eligibility.allowed) {
    return {
      success: false,
      errorBn: eligibility.reasonBn ?? 'পেআউট রিকোয়েস্ট অনুমোদিত নয়।',
    };
  }

  const payoutId = `pay-${crypto.randomUUID()}`;
  const holdEntryId = `vled-hold-${payoutId}`;
  const nowIso = new Date().toISOString();

  // Immediately insert PAYOUT_HOLD to prevent double-requests
  p4bStore.vendorLedger.unshift({
    id: holdEntryId,
    vendorId: vendor.vendorId,
    vendorCode: vendor.vendorCode,
    orderItemId: null,
    orderNo: null,
    entryType: 'PAYOUT_HOLD',
    payoutId,
    escrowBucket: 'available',
    amountPoisha: -input.requestedAmountPoisha,
    deliveredAt: null,
    maturesAt: null,
    descriptionBn: `পেআউট রিকোয়েস্ট হোল্ড (${vendor.vendorCode}) — অ্যাডমিন অনুমোদনের অপেক্ষায়।`,
    recordedByUsername: ctx.username,
    createdAt: nowIso,
  });

  const payout: VendorPayoutRequestRecord = {
    payoutId,
    vendorId: vendor.vendorId,
    vendorCode: vendor.vendorCode,
    vendorNameBn: vendor.businessNameBn,
    requestedAmountPoisha: input.requestedAmountPoisha,
    payoutMethodBn: input.payoutMethodBn?.trim() || vendor.payoutMethodBn,
    payoutAccountNo: input.payoutAccountNo?.trim() || vendor.payoutAccountNo,
    status: 'requested',
    holdLedgerEntryId: holdEntryId,
    rejectionReasonBn: null,
    paymentTrxId: null,
    proofUrl: null,
    requestedByUsername: ctx.username,
    requestedAt: nowIso,
    resolvedAt: null,
  };

  p4bStore.payoutRequests.unshift(payout);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'VENDOR_PAYOUT_REQUESTED',
    targetType: 'system',
    targetId: payout.payoutId,
    summaryBn: `${vendor.businessNameBn} (${vendor.vendorCode}) ${
      input.requestedAmountPoisha / 100
    } টাকার পেআউট রিকোয়েস্ট করেছেন (টাকা হোল্ড করা হয়েছে)।`,
    metadata: { requestedAmountPoisha: input.requestedAmountPoisha },
  });

  writePhase4BStore(p4bStore);
  // The audit entry lives in the admin store; persisting only the phase-4B
  // document would drop the payout trail on the floor.
  writeAdminStore(adminStore);
  return { success: true, payout };
}

/** Prevent recording two vendor disbursements against the same provider reference. */
function vendorPayoutTrxAlreadyPaid(
  payouts: readonly VendorPayoutRequestRecord[],
  _vendorId: string,
  paymentTrxId: string
): boolean {
  const reference = paymentTrxId.trim().toUpperCase();
  // Global cross-vendor paid paymentTrxId deduplication (REG-004).
  return payouts.some(
    (payout) =>
      payout.status === 'paid' &&
      payout.paymentTrxId?.trim().toUpperCase() === reference
  );
}

/**
 * Module E: Super Admin Approves, Rejects (releases hold), or Marks Paid (with TrxID + proof)
 */
export function resolveVendorPayoutRequest(
  ctx: ActorSecurityContext,
  input: {
    payoutId: string;
    decision: 'approve' | 'reject' | 'mark_paid';
    rejectionReasonBn?: string;
    paymentTrxId?: string;
    proofUrl?: string;
    feePoisha?: Poisha;
    senderAccountNo?: string;
    noteBn?: string;
    paidAt?: string;
    /**
     * A super admin who raised the payout themselves may still settle it, but
     * only by recording an explicit override reason. Without this, an
     * admin-initiated payout (the console's own "initiate payout" flow) could
     * never be marked paid: maker-checker would refuse every attempt forever.
     */
    emergencyOverride?: boolean;
    emergencyReasonBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  payout?: VendorPayoutRequestRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন পেআউট অনুমোদন বা পরিশোধ মার্ক করতে পারবেন।',
    };
  }

  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();

  const payout = p4bStore.payoutRequests.find(
    (p) => p.payoutId === input.payoutId
  );
  if (!payout) {
    return { success: false, errorBn: 'পেআউট রিকোয়েস্ট পাওয়া যায়নি।' };
  }

  // This service is also called directly by the legacy admin workspace route.
  // Rejecting twice would release the same hold twice; settling a rejected payout
  // would likewise corrupt escrow. Keep the transition guard at the money boundary.
  const allowedStatuses: Record<typeof input.decision, VendorPayoutRequestRecord['status'][]> = {
    approve: ['requested'],
    reject: ['requested', 'approved'],
    mark_paid: ['approved'],
  };
  if (!allowedStatuses[input.decision].includes(payout.status)) {
    return { success: false, errorBn: 'এই অবস্থায় পেআউট অনুরোধে এই সিদ্ধান্ত নেওয়া যাবে না।' };
  }

  const entries = p4bStore.vendorLedger.filter((entry) => entry.vendorId === payout.vendorId);
  const holds = entries.filter((entry) => entry.id === payout.holdLedgerEntryId &&
    entry.entryType === 'PAYOUT_HOLD' && entry.escrowBucket === 'available' &&
    entry.amountPoisha === -payout.requestedAmountPoisha && (!entry.payoutId || entry.payoutId === payout.payoutId));
  if (holds.length !== 1 || p4bStore.payoutRequests.some((row) => row !== payout && row.holdLedgerEntryId === payout.holdLedgerEntryId)) {
    return { success: false, errorBn: 'পেআউটের হোল্ড লেজারের সাথে মেলেনি। আগে হিসাব মিলিয়ে নিন।' };
  }
  if (input.decision !== 'reject' && computeVendorEscrowBalance(payout.vendorId, entries).availablePoisha < 0) {
    return { success: false, errorBn: 'সমন্বয়ের পর পেআউটের জন্য পর্যাপ্ত ব্যালেন্স নেই। আগে ভেন্ডরের হিসাব মিলিয়ে নিন।' };
  }

  if (input.decision === 'approve' || input.decision === 'mark_paid') {
    const mc = checkMakerCheckerSeparation({
      makerUsername: payout.requestedByUsername,
      checkerCtx: ctx,
      allowSuperAdminEmergencyOverride: true,
      emergencyOverride: input.emergencyOverride,
      emergencyReasonBn: input.emergencyReasonBn,
    });
    if (!mc.allowed) {
      return {
        success: false,
        errorBn: mc.errorBn,
      };
    }
  }

  const nowIso = new Date().toISOString();

  if (input.decision === 'approve') {
    payout.status = 'approved';
  } else if (input.decision === 'reject') {
    if (!input.rejectionReasonBn || input.rejectionReasonBn.trim().length < 3) {
      return {
        success: false,
        errorBn: 'পেআউট বাতিলের ক্ষেত্রে কারণ (Rejection Reason) লেখা বাধ্যতামূলক।',
      };
    }
    payout.status = 'rejected';
    payout.rejectionReasonBn = input.rejectionReasonBn.trim();
    payout.resolvedAt = nowIso;

    // Release held funds back to Available via Append-Only offsetting entry
    p4bStore.vendorLedger.unshift({
      id: `vled-rel-${payout.payoutId}`,
      vendorId: payout.vendorId,
      vendorCode: payout.vendorCode,
      orderItemId: null,
      orderNo: null,
      entryType: 'PAYOUT_HOLD_RELEASE',
      payoutId: payout.payoutId,
      escrowBucket: 'available',
      amountPoisha: payout.requestedAmountPoisha,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: `পেআউট রিকোয়েস্ট (${payout.payoutId}) বাতিল হওয়ায় হোল্ডকৃত টাকা পুনরায় Available ব্যালেন্সে ফেরত। কারণ: ${payout.rejectionReasonBn}`,
      recordedByUsername: ctx.username,
      createdAt: nowIso,
    });
  } else if (input.decision === 'mark_paid') {
    if (!input.paymentTrxId || input.paymentTrxId.trim().length < 4) {
      return {
        success: false,
        errorBn: 'পেমেন্ট পরিশোধ মার্ক করতে ট্রানজেকশন আইডি (TrxID) দেওয়া বাধ্যতামূলক।',
      };
    }
    const feePoisha = input.feePoisha ?? 0;
    if (!Number.isSafeInteger(feePoisha) || feePoisha < 0 || feePoisha >= payout.requestedAmountPoisha) {
      return { success: false, errorBn: 'পেআউট চার্জ শূন্য বা তার বেশি এবং অনুরোধের পরিমাণের চেয়ে কম হতে হবে।' };
    }
    if (vendorPayoutTrxAlreadyPaid(p4bStore.payoutRequests, payout.vendorId, input.paymentTrxId)) {
      return { success: false, errorBn: 'এই ভেন্ডরের জন্য TrxID ইতিমধ্যে পরিশোধিত পেআউটে ব্যবহৃত হয়েছে।' };
    }
    const paidIso =
      input.paidAt && Number.isFinite(Date.parse(input.paidAt))
        ? new Date(input.paidAt).toISOString()
        : nowIso;

    payout.status = 'paid';
    payout.paymentTrxId = input.paymentTrxId.trim();
    payout.proofUrl = input.proofUrl?.trim() || null;
    payout.feePoisha = feePoisha;
    payout.netPaidPoisha = Math.max(0, payout.requestedAmountPoisha - feePoisha);
    payout.senderAccountNo = input.senderAccountNo?.trim() || null;
    payout.noteBn = input.noteBn?.trim() || null;
    payout.resolvedAt = paidIso;

    // Append PAYOUT_DISBURSED audit entry (0 net impact on available since PAYOUT_HOLD already deducted it)
    p4bStore.vendorLedger.unshift({
      id: `vled-paid-${payout.payoutId}`,
      vendorId: payout.vendorId,
      vendorCode: payout.vendorCode,
      orderItemId: null,
      orderNo: null,
      entryType: 'PAYOUT_DISBURSED',
      payoutId: payout.payoutId,
      escrowBucket: 'available',
      amountPoisha: 0,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: `পেআউট পরিশোধিত (${payout.payoutMethodBn} — TrxID: ${payout.paymentTrxId}, পরিমাণ: ${
        payout.requestedAmountPoisha / 100
      } টাকা, চার্জ: ${feePoisha / 100} টাকা)।`,
      referenceNo: payout.paymentTrxId,
      paymentMethodBn: payout.payoutMethodBn,
      proofUrl: payout.proofUrl,
      noteBn: payout.noteBn,
      eventTimestamp: paidIso,
      recordedByUsername: ctx.username,
      createdAt: paidIso,
    });
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: `VENDOR_PAYOUT_${input.decision.toUpperCase()}`,
    targetType: 'system',
    targetId: payout.payoutId,
    summaryBn: `সুপার অ্যাডমিন ভেন্ডর ${payout.vendorCode}-এর পেআউট (${payout.payoutId})-এ "${input.decision}" সম্পন্ন করেছেন।`,
    metadata: {
      decision: input.decision,
      paymentTrxId: payout.paymentTrxId,
      feePoisha: payout.feePoisha,
      netPaidPoisha: payout.netPaidPoisha,
      proofUrl: payout.proofUrl,
      selfApprovalOverrideReasonBn: input.emergencyOverride
        ? input.emergencyReasonBn
        : undefined,
    },
  });

  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);

  if (input.decision === 'mark_paid' && payout.paymentTrxId) {
    postSupplierSettlementDisbursedJournal({
      payoutId: payout.payoutId,
      vendorId: payout.vendorId,
      disbursedAmountPoisha: payout.requestedAmountPoisha,
      settlementTrxRef: payout.paymentTrxId,
      makerUsername: payout.requestedByUsername || 'vendor',
      checkerUsername: ctx.username,
      reasonBn: payout.noteBn || `ভেন্ডর পেআউট পরিশোধ (${payout.payoutId})।`,
      selfApprovalOverride: Boolean(input.emergencyOverride) || payout.requestedByUsername === ctx.username,
      selfApprovalOverrideReasonBn: input.emergencyReasonBn || `সুপার অ্যাডমিন পেআউট নিষ্পত্তি (${payout.payoutId})।`,
    });
  }

  return { success: true, payout };
}

/**
 * Module E: 15-Question Vendor Onboarding Submission
 */
export function submitVendorOnboarding15Q(
  ctx: ActorSecurityContext,
  input: {
    businessNameBn: string;
    businessNameEn?: string;
    ownerNameBn: string;
    contactPhone: string;
    escrowHoldDaysOverride: number;
    payoutMethodBn: string;
    payoutAccountNo: string;
    answers15: Record<string, string>;
  },
  options?: { draft?: boolean }
): {
  success: boolean;
  errorBn?: string;
  vendor?: VendorProfileRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন নতুন কনসাইনমেন্ট ভেন্ডর অনবোর্ড করতে পারবেন।',
    };
  }

  // Verify all 15 questions are answered
  for (const q of options?.draft ? [] : VENDOR_ONBOARDING_15_QUESTIONS) {
    const ans = input.answers15[q.key];
    if (!ans || ans.trim().length < 2) {
      return {
        success: false,
        errorBn: `১৫-প্রশ্নের অনবোর্ডিং ফর্ম অসম্পূর্ণ: "${q.questionBn}" এর উত্তর দিন।`,
      };
    }
  }

  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();

  let nextNumber = p4bStore.vendors.length + 1;
  while (p4bStore.vendors.some(v => v.vendorCode === `VND-${String(nextNumber).padStart(3, '0')}`)) nextNumber++;
  const vendorCode = `VND-${String(nextNumber).padStart(3, '0')}`;

  const newVendor: VendorProfileRecord = {
    vendorId: `vnd-${crypto.randomUUID()}`,
    vendorCode,
    businessNameBn: input.businessNameBn.trim(),
    businessNameEn:
      input.businessNameEn?.trim() || input.businessNameBn.trim(),
    ownerNameBn: input.ownerNameBn.trim(),
    contactPhone: input.contactPhone.trim(),
    escrowHoldDaysOverride: input.escrowHoldDaysOverride,
    payoutMethodBn: input.payoutMethodBn.trim(),
    payoutAccountNo: input.payoutAccountNo.trim(),
    status: 'pending_onboarding',
    onboardingAnswers15: input.answers15,
    createdAt: new Date().toISOString(),
  };

  p4bStore.vendors.push(newVendor);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'VENDOR_ONBOARDED_15Q',
    targetType: 'system',
    targetId: newVendor.vendorCode,
    summaryBn: `নতুন ভেন্ডর ${newVendor.businessNameBn} (${newVendor.vendorCode}) অনবোর্ডিং অপেক্ষায় যুক্ত করা হয়েছে।`,
    metadata: { vendorCode: newVendor.vendorCode },
  });

  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);
  return { success: true, vendor: newVendor };
}

/**
 * Module E: Contract Closure Audit Guard
 * Blocks closing a vendor account unless all balances (Pending, Locked, Available, Hold, Clawback)
 * and all active warehouse stock are 0.
 */
export function auditAndCloseVendorContract(
  ctx: ActorSecurityContext,
  vendorId: string
): {
  canClose: boolean;
  closed: boolean;
  reasonBn: string;
  unsettledPoisha: Poisha;
  remainingStockUnits: number;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      canClose: false,
      closed: false,
      reasonBn: 'শুধুমাত্র সুপার অ্যাডমিন চুক্তি সমাপ্তি অডিট সম্পন্ন করতে পারবেন।',
      unsettledPoisha: 0,
      remainingStockUnits: 0,
    };
  }

  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();

  const vendor = p4bStore.vendors.find((v) => v.vendorId === vendorId);
  if (!vendor) {
    return {
      canClose: false,
      closed: false,
      reasonBn: 'ভেন্ডর খুঁজে পাওয়া যায়নি।',
      unsettledPoisha: 0,
      remainingStockUnits: 0,
    };
  }

  const entries = p4bStore.vendorLedger.filter((e) => e.vendorId === vendorId);
  const bal = computeVendorBalanceWithPayouts(vendorId, entries, p4bStore.payoutRequests);

  const unsettledPoisha =
    bal.pendingPoisha +
    bal.lockedPoisha +
    Math.abs(bal.availablePoisha) +
    Math.max(bal.payoutHoldPoisha, p4bStore.payoutRequests.filter((p) => p.vendorId === vendorId && ['requested', 'approved'].includes(p.status))
      .reduce((sum, p) => sum + p.requestedAmountPoisha, 0)) +
    bal.clawbackDebtPoisha;

  const vendorProducts = erpState.products.filter(
    (p) => p.vendorId === vendorId
  );
  let remainingStockUnits = 0;
  for (const p of vendorProducts) {
    for (const v of p.variants) {
      remainingStockUnits += v.stockOnHand + v.stockReserved + v.stockInTransit;
    }
  }

  if (unsettledPoisha > 0 || remainingStockUnits > 0) {
    return {
      canClose: false,
      closed: false,
      reasonBn: `চুক্তি সমাপ্তি ব্লকড: ভেন্ডরের অনিষ্পন্ন লেজার ব্যালেন্স ${
        unsettledPoisha / 100
      } টাকা এবং গুদামে অবশিষ্ট স্টক ${remainingStockUnits} পিস। সব বকেয়া ও স্টক নিষ্পত্তি না হলে অ্যাকাউন্ট বন্ধ করা যাবে না।`,
      unsettledPoisha,
      remainingStockUnits,
    };
  }

  vendor.status = 'closed';
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'VENDOR_CONTRACT_CLOSED_AFTER_AUDIT',
    targetType: 'system',
    targetId: vendor.vendorCode,
    summaryBn: `সকল বকেয়া ও স্টক শূন্য নিশ্চিত করে ভেন্ডর ${vendor.vendorCode}-এর চুক্তি সমাপ্ত করা হয়েছে।`,
    metadata: {},
  });

  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);
  return {
    canClose: true,
    closed: true,
    reasonBn: 'সকল বকেয়া ও স্টক নিষ্পত্তি হওয়ায় ভেন্ডর অ্যাকাউন্ট সফলভাবে ক্লোজ করা হয়েছে।',
    unsettledPoisha: 0,
    remainingStockUnits: 0,
  };
}

// ============================================================================
// 5. MANUAL COURIER PARCEL DISPATCH, REMITTANCE & VENDOR LEDGER / SETTLEMENT
// ============================================================================

const COURIER_PROVIDER_META: Record<
  CourierProvider,
  { bn: string; en: string }
> = {
  steadfast: { bn: 'Steadfast Courier', en: 'Steadfast Courier' },
  pathao: { bn: 'Pathao Courier', en: 'Pathao Courier' },
  bd_post: { bn: 'বাংলাদেশ ডাক বিভাগ (BD Post)', en: 'Bangladesh Post' },
  manual: { bn: 'ম্যানুয়াল / নিজস্ব রাইডার', en: 'Manual / Own Rider' },
  redx: { bn: 'RedX Courier', en: 'RedX Courier' },
  carrybee: { bn: 'CarryBee Courier', en: 'CarryBee Courier' },
  paperfly: { bn: 'Paperfly Courier', en: 'Paperfly Courier' },
  ecourier: { bn: 'eCourier', en: 'eCourier' },
};

export function syncLinkedOrderVendorEscrow(params: {
  ctx: ActorSecurityContext;
  erpState: ReturnType<typeof readErpState>;
  p4bStore: Phase4BPersistentStore;
  orderNo: string;
  targetStage: ManualParcelStatus;
  eventIso: string;
  proofRef?: string | null;
  proofUrl?: string | null;
  deliveryMethodBn?: string;
  noteBn?: string;
  parcelId?: string;
  courierProvider: CourierProvider;
  trackingCode?: string;
}): void {
  const {
    ctx,
    erpState,
    p4bStore,
    orderNo,
    targetStage,
    eventIso,
    proofRef,
    proofUrl,
    deliveryMethodBn,
    noteBn,
    parcelId,
    courierProvider,
    trackingCode,
  } = params;
  const ord = erpState.orders.find(
    (o) => o.orderNo.toUpperCase() === orderNo.toUpperCase()
  );
  if (!ord) return;

  const lines = erpState.orderLines.filter((l) => l.orderId === ord.id);
  if (lines.length === 0) return;

  const discountBorneBy: 'company' | 'vendor' =
    (ord as { discountBorneBy?: string }).discountBorneBy === 'vendor'
      ? 'vendor'
      : 'company';
  const orderTotalDiscountPoisha =
    ord.productDiscountPoisha !== undefined
      ? ord.productDiscountPoisha + (ord.couponDiscountPoisha ?? 0)
      : ord.discountPoisha;
  const totalGrossPayable = lines.reduce(
    (sum, line) => sum + line.snapSupplierPayablePoisha * line.quantity,
    0
  );

  const byVendor = new Map<string, { payablePoisha: number; firstLineId: string }>();
  for (const line of lines) {
    const linePayable = line.snapSupplierPayablePoisha * line.quantity;
    const prev = byVendor.get(line.vendorId);
    if (prev) {
      prev.payablePoisha += linePayable;
    } else {
      byVendor.set(line.vendorId, {
        payablePoisha: linePayable,
        firstLineId: `${line.orderId}:${line.variantId}`,
      });
    }
  }

  // Keep vendor escrow payable aligned with computeOrderFinancials when discount is vendor-borne.
  if (discountBorneBy === 'vendor' && orderTotalDiscountPoisha > 0 && totalGrossPayable > 0) {
    const targetTotalPayable = Math.max(0, totalGrossPayable - orderTotalDiscountPoisha);
    let allocatedTotal = 0;
    const vendorEntries = Array.from(byVendor.entries());
    vendorEntries.forEach(([vendorId, info], idx) => {
      if (idx === vendorEntries.length - 1) {
        info.payablePoisha = Math.max(0, targetTotalPayable - allocatedTotal);
      } else {
        const share = Math.round((info.payablePoisha * orderTotalDiscountPoisha) / totalGrossPayable);
        info.payablePoisha = Math.max(0, info.payablePoisha - share);
        allocatedTotal += info.payablePoisha;
      }
      byVendor.set(vendorId, info);
    });
  }

  for (const [vendorId, info] of byVendor.entries()) {
    if (info.payablePoisha <= 0) continue;
    const vendor = p4bStore.vendors.find((v) => v.vendorId === vendorId);
    const vendorCode = vendor?.vendorCode ?? vendorId;

    const existingEntries = p4bStore.vendorLedger.filter(
      (e) => e.vendorId === vendorId && e.orderNo === ord.orderNo
    );

    if (targetStage === 'dispatched' || targetStage === 'in_transit') {
      const hasAnyPositive = existingEntries.some((e) => e.amountPoisha > 0);
      if (!hasAnyPositive) {
        p4bStore.vendorLedger.unshift({
          id: `vled-pend-${Date.now()}-${cryptoRandomInt(100, 999)}`,
          vendorId,
          vendorCode,
          orderItemId: info.firstLineId,
          orderNo: ord.orderNo,
          entryType: 'EARNING_PENDING',
          escrowBucket: 'pending',
          amountPoisha: info.payablePoisha,
          deliveredAt: null,
          maturesAt: null,
          descriptionBn: `পার্সেল ডিসপ্যাচ (${parcelId ?? trackingCode ?? ord.orderNo}) — ডেলিভারির অপেক্ষায় পেন্ডিং এসক্রো।`,
          referenceNo: proofRef ?? trackingCode ?? null,
          paymentMethodBn: deliveryMethodBn ?? null,
          proofUrl: proofUrl ?? null,
          noteBn: noteBn ?? null,
          eventTimestamp: eventIso,
          recordedByUsername: ctx.username,
          createdAt: eventIso,
        });
      }
    } else if (targetStage === 'delivered' || targetStage === 'settled') {
      const alreadyLockedOrMatured = existingEntries.some(
        (e) =>
          (e.entryType === 'EARNING_LOCKED' || e.entryType === 'EARNING_MATURED') &&
          e.amountPoisha > 0
      );
      if (!alreadyLockedOrMatured) {
        const netPending = existingEntries
          .filter((e) => e.escrowBucket === 'pending')
          .reduce((sum, e) => sum + e.amountPoisha, 0);
        if (netPending > 0) {
          p4bStore.vendorLedger.unshift({
            id: `vled-prel-${Date.now()}-${cryptoRandomInt(100, 999)}`,
            vendorId,
            vendorCode,
            orderItemId: null,
            orderNo: ord.orderNo,
            entryType: 'EARNING_PENDING',
            escrowBucket: 'pending',
            amountPoisha: -netPending,
            deliveredAt: null,
            maturesAt: null,
            descriptionBn: `অর্ডার ${ord.orderNo} ডেলিভারড (${parcelId ?? courierProvider}) — Pending থেকে Locked এসক্রোতে স্থানান্তর।`,
            referenceNo: proofRef ?? trackingCode ?? null,
            paymentMethodBn: deliveryMethodBn ?? null,
            proofUrl: proofUrl ?? null,
            noteBn: noteBn ?? null,
            eventTimestamp: eventIso,
            recordedByUsername: ctx.username,
            createdAt: eventIso,
          });
        }

        const holdDays =
          vendor?.escrowHoldDaysOverride ??
          erpState.siteSettings.globalEscrowHoldDays ??
          7;
        const maturesAt = calculateMaturityTimestamp(eventIso, Math.max(0, holdDays));
        p4bStore.vendorLedger.unshift({
          id: `vled-lock-${Date.now()}-${cryptoRandomInt(100, 999)}`,
          vendorId,
          vendorCode,
          orderItemId: info.firstLineId,
          orderNo: ord.orderNo,
          entryType: 'EARNING_LOCKED',
          escrowBucket: 'locked',
          amountPoisha: info.payablePoisha,
          deliveredAt: eventIso,
          maturesAt,
          descriptionBn: `অর্ডার ${ord.orderNo} ডেলিভারি সম্পন্ন (${COURIER_PROVIDER_META[courierProvider].en}${trackingCode ? ` · ${trackingCode}` : ''}) — ${holdDays} দিন হোল্ড পিরিয়ডে লকড।`,
          referenceNo: proofRef ?? trackingCode ?? null,
          paymentMethodBn: deliveryMethodBn ?? null,
          proofUrl: proofUrl ?? null,
          noteBn: noteBn ?? null,
          eventTimestamp: eventIso,
          recordedByUsername: ctx.username,
          createdAt: eventIso,
        });
      }
    } else if (targetStage === 'returned') {
      const netPending = existingEntries
        .filter((e) => e.escrowBucket === 'pending')
        .reduce((sum, e) => sum + e.amountPoisha, 0);
      if (netPending > 0) {
        p4bStore.vendorLedger.unshift({
          id: `vled-ret-${Date.now()}-${cryptoRandomInt(100, 999)}`,
          vendorId,
          vendorCode,
          orderItemId: null,
          orderNo: ord.orderNo,
          entryType: 'HOLD_PERIOD_RETURN_REVERSAL',
          escrowBucket: 'pending',
          amountPoisha: -netPending,
          deliveredAt: null,
          maturesAt: null,
          descriptionBn: `পার্সেল রিটার্ন হওয়ায় পেন্ডিং এসক্রো সমন্বয় (${ord.orderNo})।`,
          referenceNo: proofRef ?? trackingCode ?? null,
          paymentMethodBn: deliveryMethodBn ?? null,
          proofUrl: proofUrl ?? null,
          noteBn: noteBn ?? null,
          eventTimestamp: eventIso,
          recordedByUsername: ctx.username,
          createdAt: eventIso,
        });
      }
    }
  }
}

export function upsertManualCourierParcel(
  ctx: ActorSecurityContext,
  input: {
    parcelId?: string;
    isStandalone: boolean;
    orderNo?: string | null;
    courierProvider: CourierProvider;
    deliveryMethodBn: string;
    consignmentId?: string;
    trackingCode?: string;
    districtId?: number | null;
    districtNameBn?: string;
    upazilaId?: number | null;
    upazilaNameBn?: string;
    destinationAddressBn: string;
    dispatchedAt?: string;
    deliveredAt?: string | null;
    returnedAt?: string | null;
    collectableCodPoisha: Poisha;
    courierChargePoisha: Poisha;
    riderName?: string | null;
    riderPhone?: string | null;
    status: ManualParcelStatus;
    proofRef?: string | null;
    proofUrl?: string | null;
    noteBn?: string;
    vendorIds?: string[];
  }
): {
  success: boolean;
  errorBn?: string;
  parcel?: ManualCourierParcelRecord;
} {
  if (!['super_admin', 'packaging_manager'].includes(ctx.roleSlug)) {
    return {
      success: false,
      errorBn: 'কুরিয়ার পার্সেল এন্ট্রি করার অনুমতি আপনার রোলের নেই।',
    };
  }
  if (input.courierProvider === 'redx' && !getCourierProviderBySlugInternal('redx')?.isActive) {
    return {
      success: false,
      errorBn: 'RedX বর্তমানে নিষ্ক্রিয়। কুরিয়ার প্রোফাইলস থেকে RedX সক্রিয় করুন অথবা অন্য কুরিয়ার নির্বাচন করুন।',
    };
  }
  if (
    !Number.isSafeInteger(input.collectableCodPoisha) ||
    input.collectableCodPoisha < 0 ||
    !Number.isSafeInteger(input.courierChargePoisha) ||
    input.courierChargePoisha < 0
  ) {
    return {
      success: false,
      errorBn: 'COD এবং কুরিয়ার চার্জ অবশ্যই শূন্য বা ধনাত্মক পূর্ণ সংখ্যা (পয়সা) হতে হবে।',
    };
  }

  // A parcel edit is not remittance evidence. Only the remittance workflow
  // can mark a linked parcel or its order as settled.
  if (input.status === 'settled') {
    return {
      success: false,
      errorBn: 'পার্সেল সম্পাদনা থেকে সিওডি নিষ্পত্তি করা যাবে না। কুরিয়ার রেমিট্যান্স রেকর্ড করুন।',
    };
  }

  const nowIso = new Date().toISOString();
  const dispatchedIso =
    input.dispatchedAt && Number.isFinite(Date.parse(input.dispatchedAt))
      ? new Date(input.dispatchedAt).toISOString()
      : nowIso;
  const deliveredIso = input.status === 'delivered'
    ? input.deliveredAt && Number.isFinite(Date.parse(input.deliveredAt))
      ? new Date(input.deliveredAt).toISOString()
      : nowIso
    : null;
  const returnedIso =
    input.status !== 'returned' ? null : input.returnedAt && Number.isFinite(Date.parse(input.returnedAt))
      ? new Date(input.returnedAt).toISOString()
      : input.status === 'returned'
      ? nowIso
      : null;

  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();
  p4bStore.manualCourierParcels = p4bStore.manualCourierParcels ?? [];

  let linkedOrderStatusBefore: string | null = null;
  let linkedOrder: (typeof erpState.orders)[number] | undefined;
  const trimmedOrderNo = input.orderNo?.trim() || null;
  if (!input.isStandalone && trimmedOrderNo) {
    linkedOrder = erpState.orders.find(
      (o) => o.orderNo.toUpperCase() === trimmedOrderNo.toUpperCase()
    );
    linkedOrderStatusBefore = linkedOrder?.status ?? null;
    if (!linkedOrder) {
      return {
        success: false,
        errorBn: `অর্ডার নম্বর "${trimmedOrderNo}" সিস্টেমে খুঁজে পাওয়া যায়নি। স্বতন্ত্র পার্সেল হলে Standalone বেছে নিন।`,
      };
    }
  }

  const existingIdx = input.parcelId
    ? p4bStore.manualCourierParcels.findIndex((p) => p.parcelId === input.parcelId)
    : linkedOrder
    ? p4bStore.manualCourierParcels.findIndex(
        (p) => !p.isStandalone && p.orderNo?.toUpperCase() === linkedOrder!.orderNo.toUpperCase()
      )
    : -1;
  const existing = existingIdx >= 0 ? p4bStore.manualCourierParcels[existingIdx] : undefined;

  const distObj = input.districtId
    ? BD_DISTRICTS.find((d) => d.id === input.districtId)
    : linkedOrder?.districtId
    ? BD_DISTRICTS.find((d) => d.id === linkedOrder!.districtId)
    : undefined;

  const resolvedDistrictNameBn =
    input.districtNameBn?.trim() ||
    distObj?.name_bn ||
    linkedOrder?.districtNameBn ||
    'অনির্ধারিত';
  const resolvedUpazilaNameBn =
    input.upazilaNameBn?.trim() || linkedOrder?.upazilaNameBn || '';

  const orderVendorIds = linkedOrder
    ? Array.from(
        new Set(
          erpState.orderLines
            .filter((l) => l.orderId === linkedOrder!.id)
            .map((l) => l.vendorId)
        )
      )
    : [];
  const vendorIds = Array.from(
    new Set([...(input.vendorIds ?? []), ...orderVendorIds])
  ).filter(Boolean);

  const rawInputTracking = cleanCourierIdentifier(input.trackingCode);
  const rawInputConsignment = cleanCourierIdentifier(input.consignmentId);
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
  ]);
  if (rawInputTracking && placeholderTrackings.has(rawInputTracking.toLowerCase())) {
    return {
      success: false,
      errorBn: 'ডামি বা প্লেসহোল্ডার ট্র্যাকিং কোড গ্রহণযোগ্য নয় (আসল কুরিয়ার কোড দিন)।',
    };
  }

  const parcelId =
    existing?.parcelId ??
    `PCL-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${cryptoRandomInt(1000, 9999)}`;

  const resolvedConsignmentId =
    rawInputConsignment || existing?.consignmentId || `CNS-${parcelId}`;
  const resolvedTrackingCode =
    rawInputTracking || existing?.trackingCode || `TRK-${parcelId}`;

  const dupParcelConflict = findDuplicateCourierIdentifier(erpState, {
    trackingCode: resolvedTrackingCode,
    consignmentId: resolvedConsignmentId,
    excludeOrderNo: linkedOrder?.orderNo ?? (trimmedOrderNo || null),
    manualParcels: p4bStore.manualCourierParcels,
    excludeParcelId: existing?.parcelId ?? null,
  });
  if (dupParcelConflict) {
    return {
      success: false,
      errorBn:
        dupParcelConflict.field === 'consignmentId'
          ? `কনসাইনমেন্ট আইডি "${dupParcelConflict.value}" ইতোমধ্যে অর্ডার/পার্সেল ${dupParcelConflict.conflictRef}-এ ব্যবহৃত হয়েছে। ডুপ্লিকেট কনসাইনমেন্ট আইডি গ্রহণযোগ্য নয়।`
          : `ট্র্যাকিং কোড "${dupParcelConflict.value}" ইতোমধ্যে অর্ডার/পার্সেল ${dupParcelConflict.conflictRef}-এ ব্যবহৃত হয়েছে। ডুপ্লিকেট ট্র্যাকিং আইডি গ্রহণযোগ্য নয়।`,
    };
  }

  const record: ManualCourierParcelRecord = {
    parcelId,
    isStandalone: input.isStandalone || !linkedOrder,
    orderNo: linkedOrder ? linkedOrder.orderNo : trimmedOrderNo,
    courierProvider: input.courierProvider,
    deliveryMethodBn: input.deliveryMethodBn.trim() || 'হোম ডেলিভারি (COD)',
    consignmentId: resolvedConsignmentId,
    trackingCode: resolvedTrackingCode,
    districtId: input.districtId ?? linkedOrder?.districtId ?? distObj?.id ?? null,
    districtNameBn: resolvedDistrictNameBn,
    upazilaId: input.upazilaId ?? linkedOrder?.upazilaId ?? null,
    upazilaNameBn: resolvedUpazilaNameBn,
    destinationAddressBn:
      input.destinationAddressBn?.trim() ||
      linkedOrder?.streetAddress ||
      existing?.destinationAddressBn ||
      '',
    dispatchedAt: dispatchedIso,
    deliveredAt: deliveredIso,
    returnedAt: returnedIso,
    collectableCodPoisha: input.collectableCodPoisha,
    courierChargePoisha: input.courierChargePoisha,
    riderName: input.riderName?.trim() || null,
    riderPhone: input.riderPhone?.trim() || null,
    status: input.status,
    proofRef: input.proofRef?.trim() || null,
    proofUrl: input.proofUrl?.trim() || null,
    noteBn: input.noteBn?.trim() || '',
    vendorIds,
    recordedByUsername: ctx.username,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  if (existingIdx >= 0) {
    p4bStore.manualCourierParcels[existingIdx] = record;
  } else {
    p4bStore.manualCourierParcels.unshift(record);
  }

  // Auto-sync linked order & vendor escrow
  if (linkedOrder) {
    linkedOrder.courierProvider = record.courierProvider;
    linkedOrder.consignmentId = record.consignmentId;
    linkedOrder.trackingCode = record.trackingCode;

    if (record.status === 'dispatched') {
      if (
        ['pending_confirmation', 'confirmed', 'packed'].includes(linkedOrder.status)
      ) {
        linkedOrder.status = 'shipped';
      }
    } else if (record.status === 'in_transit') {
      if (
        ['pending_confirmation', 'confirmed', 'packed', 'shipped'].includes(
          linkedOrder.status
        )
      ) {
        linkedOrder.status = 'out_for_delivery';
      }
    } else if (record.status === 'delivered') {
      linkedOrder.status = 'delivered';
      const deliveredIso = linkedOrder.deliveredAt ?? record.deliveredAt ?? nowIso;
      linkedOrder.deliveredAt = deliveredIso;
      for (const line of erpState.orderLines) {
        if (line.orderId === linkedOrder.id) {
          line.itemStatus = 'delivered';
          line.deliveredAt = line.deliveredAt ?? deliveredIso;
        }
      }
    } else if (record.status === 'returned') {
      linkedOrder.status = 'returned';
    }
    linkedOrder.nextBestAction = deriveNextBestAction(linkedOrder);

    syncLinkedOrderVendorEscrow({
      ctx,
      erpState,
      p4bStore,
      orderNo: linkedOrder.orderNo,
      targetStage: record.status,
      eventIso:
        record.status === 'delivered' || record.status === 'settled'
          ? linkedOrder.deliveredAt ?? record.deliveredAt ?? record.dispatchedAt
          : record.dispatchedAt,
      proofRef: record.proofRef,
      proofUrl: record.proofUrl,
      deliveryMethodBn: record.deliveryMethodBn,
      noteBn: record.noteBn,
      parcelId: record.parcelId,
      courierProvider: record.courierProvider,
      trackingCode: record.trackingCode,
    });
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: existing ? 'MANUAL_COURIER_PARCEL_UPDATED' : 'MANUAL_COURIER_PARCEL_RECORDED',
    targetType: linkedOrder ? 'order' : 'system',
    targetId: linkedOrder ? linkedOrder.orderNo : record.parcelId,
    summaryBn: `কুরিয়ার পার্সেল ${record.parcelId} (${COURIER_PROVIDER_META[record.courierProvider].en}) — ${record.districtNameBn}, COD ৳${record.collectableCodPoisha / 100}, স্ট্যাটাস: ${record.status}${linkedOrder ? ` (অর্ডার ${linkedOrder.orderNo} ও ভেন্ডর এসক্রো সমন্বিত)` : ' (স্বতন্ত্র)'}।`,
    metadata: {
      parcelId: record.parcelId,
      orderNo: record.orderNo,
      courierProvider: record.courierProvider,
      status: record.status,
      collectableCodPoisha: record.collectableCodPoisha,
      courierChargePoisha: record.courierChargePoisha,
      dispatchedAt: record.dispatchedAt,
      deliveredAt: record.deliveredAt,
      proofRef: record.proofRef,
    },
  });

  writeErpState(erpState);
  if (linkedOrder && linkedOrderStatusBefore !== null) {
    queueOrderStatusSmsIfEnabled({
      orderNo: linkedOrder.orderNo,
      previousStatus: linkedOrderStatusBefore,
      nextStatus: linkedOrder.status,
      eventId: `manual-courier-${record.parcelId}-${linkedOrderStatusBefore}-${linkedOrder.status}`,
    });
  }
  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);
  return { success: true, parcel: record };
}

export function recordManualCourierRemittance(
  ctx: ActorSecurityContext,
  input: {
    isStandalone: boolean;
    parcelId?: string | null;
    orderNo?: string | null;
    courierProvider: CourierProvider;
    consignmentId?: string;
    settlementRef: string;
    paymentChannelBn: string;
    expectedCodPoisha: Poisha;
    courierFeeDeductedPoisha: Poisha;
    adjustmentPoisha?: Poisha;
    remittedAmountPoisha: Poisha;
    settledAt?: string;
    proofUrl?: string | null;
    noteBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  record?: CourierRemittanceLedgerRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন কুরিয়ার পেমেন্ট/রেমিট্যান্স গ্রহণ রেকর্ড করতে পারবেন।',
    };
  }
  if (input.courierProvider === 'redx' && !getCourierProviderBySlugInternal('redx')?.isActive) {
    return {
      success: false,
      errorBn: 'RedX বর্তমানে নিষ্ক্রিয় থাকায় নতুন লেনদেন অনুমোদিত নয়।',
    };
  }
  const adjustmentPoisha = input.adjustmentPoisha ?? 0;
  if (
    !Number.isSafeInteger(input.expectedCodPoisha) ||
    input.expectedCodPoisha < 0 ||
    !Number.isSafeInteger(input.courierFeeDeductedPoisha) ||
    input.courierFeeDeductedPoisha < 0 ||
    !Number.isSafeInteger(adjustmentPoisha) ||
    adjustmentPoisha < 0 ||
    !Number.isSafeInteger(input.remittedAmountPoisha) ||
    input.remittedAmountPoisha < 0
  ) {
    return {
      success: false,
      errorBn: 'সব টাকার অঙ্ক শূন্য বা ধনাত্মক পূর্ণ সংখ্যা (পয়সা) হতে হবে।',
    };
  }
  if (
    input.remittedAmountPoisha === 0 &&
    input.courierFeeDeductedPoisha === 0 &&
    adjustmentPoisha === 0
  ) {
    return {
      success: false,
      errorBn: 'প্রাপ্ত টাকা, কুরিয়ার চার্জ বা সমন্বয়ের কমপক্ষে একটি ০-এর বেশি হতে হবে।',
    };
  }

  const nowIso = new Date().toISOString();
  const settledIso =
    input.settledAt && Number.isFinite(Date.parse(input.settledAt))
      ? new Date(input.settledAt).toISOString()
      : nowIso;

  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();
  p4bStore.manualCourierParcels = p4bStore.manualCourierParcels ?? [];

  const trimmedOrderNo = input.orderNo?.trim() || '';
  const linkedOrder =
    !input.isStandalone && trimmedOrderNo
      ? erpState.orders.find(
          (o) => o.orderNo.toUpperCase() === trimmedOrderNo.toUpperCase()
        )
      : undefined;
  const remittanceLinkedOrderStatusBefore = linkedOrder?.status ?? null;

  if (!input.isStandalone && trimmedOrderNo && !linkedOrder && !input.parcelId) {
    return {
      success: false,
      errorBn: `অর্ডার নম্বর "${trimmedOrderNo}" পাওয়া যায়নি।`,
    };
  }

  const linkedParcel = input.parcelId
    ? p4bStore.manualCourierParcels.find((p) => p.parcelId === input.parcelId)
    : linkedOrder
    ? p4bStore.manualCourierParcels.find(
        (p) => p.orderNo?.toUpperCase() === linkedOrder.orderNo.toUpperCase()
      )
    : undefined;

  if (input.parcelId && !linkedParcel) {
    return { success: false, errorBn: 'নির্বাচিত পার্সেল পাওয়া যায়নি।' };
  }
  if (input.isStandalone && (input.parcelId || trimmedOrderNo)) {
    return { success: false, errorBn: 'স্বতন্ত্র রেমিট্যান্সে অর্ডার বা পার্সেল যুক্ত করা যাবে না।' };
  }
  if (linkedParcel && (linkedParcel.courierProvider !== input.courierProvider ||
      (linkedOrder && (linkedParcel.orderNo ?? '').trim().toUpperCase() !== linkedOrder.orderNo.trim().toUpperCase()))) {
    return { success: false, errorBn: 'পার্সেল, অর্ডার ও কুরিয়ার মিলছে না।' };
  }
  if (linkedOrder && linkedOrder.courierProvider !== input.courierProvider) {
    return { success: false, errorBn: 'অর্ডার ও রেমিট্যান্সের কুরিয়ার মিলছে না।' };
  }
  const ref = input.settlementRef.trim();
  if (!ref) return { success: false, errorBn: 'সেটেলমেন্ট রেফারেন্স প্রয়োজন।' };
  if (p4bStore.courierRemittanceLedger.some((r) => r.courierProvider === input.courierProvider &&
      r.settlementRef.trim().toUpperCase() === ref.toUpperCase() &&
      (linkedOrder ? !r.isStandalone && (r.orderNo ?? '').trim().toUpperCase() === linkedOrder.orderNo.trim().toUpperCase()
        : linkedParcel ? r.parcelId === linkedParcel.parcelId : r.isStandalone && !r.parcelId))) {
    return { success: false, errorBn: 'এই রেফারেন্সে ইতোমধ্যে রেমিট্যান্স রয়েছে।' };
  }

  const isClosedOrder = Boolean(
    linkedOrder &&
      (linkedOrder.status === 'cancelled' ||
        linkedOrder.status === 'returned' ||
        linkedOrder.status === 'return_initiated' ||
        linkedOrder.paymentStatus === 'refunded')
  );
  if (linkedOrder) {
    // Reject expectedCodPoisha mismatch & over-remittance (REG-013).
    const priorLinked = orderLinkedRemittances(linkedOrder.orderNo, p4bStore.courierRemittanceLedger);
    const priorCovered = isClosedOrder
      ? 0
      : priorLinked.reduce(
          (sum, r) => sum + r.remittedAmountPoisha + r.courierFeeDeductedPoisha + (r.adjustmentPoisha ?? 0),
          0
        );
    const incomingCovered =
      input.remittedAmountPoisha + input.courierFeeDeductedPoisha + adjustmentPoisha;
    if (
      linkedOrder.codCollectablePoisha > 0 &&
      input.expectedCodPoisha !== 0 &&
      input.expectedCodPoisha !== linkedOrder.codCollectablePoisha
    ) {
      return {
        success: false,
        errorBn: 'প্রত্যাশিত COD পরিমাণ অর্ডারের codCollectablePoisha-এর সাথে মিলছে না।',
      };
    }
    if (
      linkedOrder.codCollectablePoisha >= 0 &&
      priorCovered + incomingCovered > linkedOrder.codCollectablePoisha
    ) {
      return {
        success: false,
        errorBn: 'মোট রেমিট্যান্স, ফি ও সমন্বয়ের যোগফল অর্ডারের প্রাপ্য COD-এর চেয়ে বেশি হতে পারে না।',
      };
    }
  } else if (linkedParcel && linkedParcel.status !== 'returned') {
    // Hybrid overpayment guard: block accidental over-remittance on single standalone parcels.
    // Batch / unlinked standalone bank transfers remain allowed and surface as overpaymentCreditPoisha.
    const priorParcelCovered = p4bStore.courierRemittanceLedger
      .filter((r) => r.parcelId === linkedParcel.parcelId)
      .reduce(
        (sum, r) =>
          sum + r.remittedAmountPoisha + r.courierFeeDeductedPoisha + (r.adjustmentPoisha ?? 0),
        0
      );
    const incomingParcelCovered =
      input.remittedAmountPoisha + input.courierFeeDeductedPoisha + adjustmentPoisha;
    if (
      linkedParcel.collectableCodPoisha > 0 &&
      input.expectedCodPoisha !== 0 &&
      input.expectedCodPoisha !== linkedParcel.collectableCodPoisha
    ) {
      return {
        success: false,
        errorBn: 'প্রত্যাশিত COD পরিমাণ পার্সেলের collectableCodPoisha-এর সাথে মিলছে না।',
      };
    }
    if (
      linkedParcel.collectableCodPoisha >= 0 &&
      priorParcelCovered + incomingParcelCovered > linkedParcel.collectableCodPoisha
    ) {
      return {
        success: false,
        errorBn: 'মোট রেমিট্যান্স, ফি ও সমন্বয়ের যোগফল পার্সেলের প্রাপ্য COD-এর চেয়ে বেশি হতে পারে না।',
      };
    }
  }

  const netExpected = Math.max(
    0,
    input.expectedCodPoisha - input.courierFeeDeductedPoisha - adjustmentPoisha
  );
  const shortPaymentPoisha =
    input.expectedCodPoisha > 0
      ? Math.max(0, netExpected - input.remittedAmountPoisha)
      : 0;

  const record: CourierRemittanceLedgerRecord = {
    id: `rem-man-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    settlementRef: input.settlementRef.trim(),
    courierProvider: input.courierProvider,
    orderNo: linkedOrder?.orderNo ?? linkedParcel?.orderNo ?? (trimmedOrderNo || 'STANDALONE'),
    consignmentId:
      input.consignmentId?.trim() ||
      linkedParcel?.consignmentId ||
      linkedOrder?.consignmentId ||
      input.settlementRef.trim(),
    expectedCodPoisha: input.expectedCodPoisha,
    courierFeeDeductedPoisha: input.courierFeeDeductedPoisha,
    remittedAmountPoisha: input.remittedAmountPoisha,
    shortPaymentPoisha,
    isShortPaymentFlagged: shortPaymentPoisha > 0,
    recordedByUsername: ctx.username,
    createdAt: settledIso,
    parcelId: linkedParcel?.parcelId ?? input.parcelId ?? null,
    isStandalone: Boolean(input.isStandalone || (!linkedOrder && !linkedParcel)),
    adjustmentPoisha,
    paymentChannelBn: input.paymentChannelBn.trim() || 'ব্যাংক ট্রান্সফার',
    settledAt: settledIso,
    proofUrl: input.proofUrl?.trim() || null,
    noteBn: input.noteBn?.trim() || '',
  };

  p4bStore.courierRemittanceLedger.unshift(record);

  const fullyReconciled = Boolean(linkedOrder && !isClosedOrder &&
    (!linkedParcel || linkedParcel.status !== 'returned') &&
    isOrderRemittanceFullyReconciled(linkedOrder.codCollectablePoisha, input.courierProvider,
      orderLinkedRemittances(linkedOrder.orderNo, p4bStore.courierRemittanceLedger)));

  if (linkedOrder && !isClosedOrder && linkedParcel && linkedParcel.status !== 'returned') {
    // Do not mark partial, ambiguous or standalone settlements as complete.
    if (fullyReconciled) linkedParcel.status = 'settled';
    else if (linkedParcel.status !== 'settled') linkedParcel.status = 'delivered';
    linkedParcel.deliveredAt = linkedParcel.deliveredAt ?? settledIso;
    linkedParcel.updatedAt = nowIso;
  }

  if (linkedOrder && !isClosedOrder) {
    if (fullyReconciled) linkedOrder.paymentStatus = 'remitted';
    if (linkedOrder.status !== 'delivered') linkedOrder.status = 'delivered';
    const deliveredIso = linkedOrder.deliveredAt ?? linkedParcel?.deliveredAt ?? settledIso;
    linkedOrder.deliveredAt = deliveredIso;
    for (const line of erpState.orderLines) {
      if (line.orderId === linkedOrder.id) {
        line.itemStatus = 'delivered';
        line.deliveredAt = line.deliveredAt ?? deliveredIso;
      }
    }
    linkedOrder.nextBestAction = deriveNextBestAction(linkedOrder);

    syncLinkedOrderVendorEscrow({
      ctx, erpState, p4bStore, orderNo: linkedOrder.orderNo,
      targetStage: fullyReconciled ? 'settled' : 'delivered',
      eventIso: linkedOrder.deliveredAt ?? linkedParcel?.deliveredAt ?? settledIso,
      proofRef: record.settlementRef, proofUrl: record.proofUrl,
      deliveryMethodBn: record.paymentChannelBn, noteBn: record.noteBn,
      parcelId: linkedParcel?.parcelId, courierProvider: record.courierProvider,
      trackingCode: linkedOrder.trackingCode ?? undefined,
    });
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'MANUAL_COURIER_REMITTANCE_RECORDED',
    targetType: linkedOrder ? 'order' : 'system',
    targetId: linkedOrder ? linkedOrder.orderNo : record.id,
    summaryBn: `কুরিয়ার পেমেন্ট গ্রহণ (${COURIER_PROVIDER_META[record.courierProvider].en}) — রেফারেন্স ${record.settlementRef}, প্রাপ্ত ৳${record.remittedAmountPoisha / 100}, চার্জ ৳${record.courierFeeDeductedPoisha / 100}${record.orderNo !== 'STANDALONE' ? ` (${record.orderNo})` : ' (স্বতন্ত্র)'}।`,
    metadata: {
      remittanceId: record.id,
      settlementRef: record.settlementRef,
      courierProvider: record.courierProvider,
      remittedAmountPoisha: record.remittedAmountPoisha,
      courierFeeDeductedPoisha: record.courierFeeDeductedPoisha,
      adjustmentPoisha,
      shortPaymentPoisha,
      settledAt: settledIso,
      proofUrl: record.proofUrl,
    },
  });

  writeErpState(erpState);
  if (linkedOrder && remittanceLinkedOrderStatusBefore !== null) {
    queueOrderStatusSmsIfEnabled({
      orderNo: linkedOrder.orderNo,
      previousStatus: remittanceLinkedOrderStatusBefore,
      nextStatus: linkedOrder.status,
      eventId: `manual-remittance-${record.id}-${remittanceLinkedOrderStatusBefore}-${linkedOrder.status}`,
    });
  }
  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);

  if (!record.isStandalone && linkedOrder) {
    postCourierRemittanceJournal({
      settlementRef: record.settlementRef,
      orderNo: linkedOrder.orderNo,
      expectedCodPoisha: record.expectedCodPoisha,
      courierFeeDeductedPoisha: record.courierFeeDeductedPoisha,
      adjustmentPoisha: record.adjustmentPoisha ?? 0,
      remittedCashPoisha: record.remittedAmountPoisha,
      actorUsername: ctx.username,
      idempotencyKey: `gl-remit-${record.id}`,
    });
  }

  return { success: true, record };
}

/**
 * Courier fees for one provider, on an accrued basis.
 *
 * A receivable is COD minus what the courier actually kept. The courier keeps the fee it
 * deducted on a remittance, plus the charge of a delivered/settled parcel that no remittance
 * has covered yet. A standalone (batch) remittance has no parcel link, so it is treated as
 * settling that provider's oldest uncovered parcels up to its expected COD — otherwise the
 * parcel charge and the batch fee would both be counted for the same money.
 */
export function computeCourierProviderFees(input: {
  parcels: Array<
    Pick<
      ManualCourierParcelRecord,
      'parcelId' | 'orderNo' | 'status' | 'collectableCodPoisha' | 'courierChargePoisha'
    > & { deliveredAt?: string | null; createdAt?: string }
  >;
  remittances: Array<
    Pick<
      CourierRemittanceLedgerRecord,
      'parcelId' | 'orderNo' | 'isStandalone' | 'expectedCodPoisha' | 'courierFeeDeductedPoisha'
    >
  >;
}): {
  effectiveFeesPoisha: number;
  remittanceFeeTotal: number;
  accruedUncoveredFeesPoisha: number;
} {
  const remittanceFeeTotal = input.remittances.reduce(
    (sum, r) => sum + r.courierFeeDeductedPoisha,
    0
  );

  const coveredParcelIds = new Set<string>();
  const coveredOrderKeys = new Set<string>();
  for (const r of input.remittances) {
    if (r.parcelId) coveredParcelIds.add(r.parcelId);
    const orderKey = r.orderNo?.trim().toUpperCase() || '';
    if (orderKey && orderKey !== 'STANDALONE') coveredOrderKeys.add(orderKey);
  }

  // Sort uncovered delivered/settled parcels oldest-first (FIFO) when timestamps are present (REG-016).
  const uncovered = input.parcels
    .filter((p) => p.status === 'delivered' || p.status === 'settled')
    .filter(
      (p) =>
        !coveredParcelIds.has(p.parcelId) &&
        !(p.orderNo && coveredOrderKeys.has(p.orderNo.trim().toUpperCase()))
    )
    .map((p, idx) => ({
      codPoisha: p.collectableCodPoisha,
      feePoisha: p.courierChargePoisha,
      sortKey: p.deliveredAt || p.createdAt || '',
      idx,
    }))
    .sort((a, b) =>
      a.sortKey && b.sortKey ? a.sortKey.localeCompare(b.sortKey) || a.idx - b.idx : a.idx - b.idx
    );

  for (const r of input.remittances) {
    if (!r.isStandalone) continue;
    let budget = r.expectedCodPoisha;
    while (uncovered.length > 0 && budget > 0) {
      const next = uncovered[0];
      if (!next || next.codPoisha > budget) break;
      budget -= next.codPoisha;
      uncovered.shift();
    }
  }

  const accruedUncoveredFeesPoisha = uncovered.reduce((sum, p) => sum + p.feePoisha, 0);
  return {
    effectiveFeesPoisha: remittanceFeeTotal + accruedUncoveredFeesPoisha,
    remittanceFeeTotal,
    accruedUncoveredFeesPoisha,
  };
}

export function computeManualCourierAccountsSummary(): ManualCourierAccountsSummary {
  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const parcels = p4bStore.manualCourierParcels ?? [];
  const remittances = p4bStore.courierRemittanceLedger;
  const claims = p4bStore.courierClaims;

  const coreProviders: CourierProvider[] = ['steadfast', 'pathao', 'bd_post', 'manual'];
  const extraKnownProviders: CourierProvider[] = ['redx', 'carrybee', 'paperfly', 'ecourier'];
  const hubProviders = listCourierProvidersPublic();
  const activeHubSlugs = new Set(hubProviders.filter((p) => p.isActive).map((p) => p.slug));

  const providersToRender: CourierProvider[] = [...coreProviders];
  for (const extra of extraKnownProviders) {
    const hasActivity =
      activeHubSlugs.has(extra) ||
      erpState.orders.some((o) => o.courierProvider === extra) ||
      parcels.some((p) => p.courierProvider === extra) ||
      remittances.some((r) => r.courierProvider === extra) ||
      claims.some((c) => c.courierProvider === extra);
    if (hasActivity) providersToRender.push(extra);
  }

  const parcelByOrderUpper = new Map<string, ManualCourierParcelRecord>();
  for (const parcel of parcels) {
    if (!parcel.isStandalone && parcel.orderNo) {
      parcelByOrderUpper.set(parcel.orderNo.trim().toUpperCase(), parcel);
    }
  }

  const summaries: ManualCourierProviderAccountSummary[] = providersToRender.map((provider) => {
    const provParcels = parcels.filter((p) => p.courierProvider === provider);
    // Orders with this provider that do NOT have an overriding ManualCourierParcelRecord
    const unlinkedProvOrders = erpState.orders.filter((o) => {
      if (o.courierProvider !== provider) return false;
      const existingParcel = parcelByOrderUpper.get(o.orderNo.trim().toUpperCase());
      if (existingParcel) return false;
      return ['shipped', 'out_for_delivery', 'delivered', 'returned'].includes(o.status);
    });

    let totalParcelsSent = 0;
    let inTransitParcels = 0;
    let deliveredParcels = 0;
    let returnedParcels = 0;
    let settledParcels = 0;
    let inTransitCodPoisha = 0;
    let deliveredCollectableCodPoisha = 0;

    const countedOrderKeys = new Set<string>();
    const countedParcelIds = new Set<string>();

    for (const p of provParcels) {
      totalParcelsSent += 1;
      countedParcelIds.add(p.parcelId);
      if (p.orderNo) countedOrderKeys.add(p.orderNo.trim().toUpperCase());

      if (p.status === 'dispatched' || p.status === 'in_transit') {
        inTransitParcels += 1;
        inTransitCodPoisha += p.collectableCodPoisha;
      } else if (p.status === 'delivered') {
        deliveredParcels += 1;
        deliveredCollectableCodPoisha += p.collectableCodPoisha;
      } else if (p.status === 'settled') {
        deliveredParcels += 1;
        settledParcels += 1;
        deliveredCollectableCodPoisha += p.collectableCodPoisha;
      } else if (p.status === 'returned') {
        returnedParcels += 1;
      }
    }

    for (const o of unlinkedProvOrders) {
      totalParcelsSent += 1;
      countedOrderKeys.add(o.orderNo.trim().toUpperCase());
      if (o.status === 'shipped' || o.status === 'out_for_delivery') {
        inTransitParcels += 1;
        inTransitCodPoisha += o.codCollectablePoisha;
      } else if (o.status === 'delivered') {
        deliveredParcels += 1;
        if (o.paymentStatus === 'remitted') settledParcels += 1;
        deliveredCollectableCodPoisha += o.codCollectablePoisha;
      } else if (o.status === 'returned') {
        returnedParcels += 1;
      }
    }

    const provRemittances = remittances.filter((r) => r.courierProvider === provider);
    let totalAdjustmentsPoisha = 0;
    let totalReceivedPoisha = 0;
    let shortPaymentTotalPoisha = 0;

    for (const r of provRemittances) {
      totalAdjustmentsPoisha += r.adjustmentPoisha ?? 0;
      totalReceivedPoisha += r.remittedAmountPoisha;
      shortPaymentTotalPoisha += r.shortPaymentPoisha;

      const orderKey = r.orderNo?.trim().toUpperCase() || '';
      const alreadyCountedParcelOrOrder =
        (r.parcelId && countedParcelIds.has(r.parcelId)) ||
        (orderKey && orderKey !== 'STANDALONE' && countedOrderKeys.has(orderKey));

      if (!r.isStandalone && !alreadyCountedParcelOrOrder && r.expectedCodPoisha > 0) {
        deliveredCollectableCodPoisha += r.expectedCodPoisha;
        settledParcels += 1;
        totalParcelsSent += 1;
        if (orderKey && orderKey !== 'STANDALONE') countedOrderKeys.add(orderKey);
        if (r.parcelId) countedParcelIds.add(r.parcelId);
      }
    }

    const { effectiveFeesPoisha } = computeCourierProviderFees({
      parcels: provParcels,
      remittances: provRemittances,
    });

    const rawNetPoisha =
      deliveredCollectableCodPoisha -
      effectiveFeesPoisha -
      totalAdjustmentsPoisha -
      totalReceivedPoisha;
    const netReceivablePoisha = Math.max(0, rawNetPoisha);
    const overpaymentCreditPoisha = Math.max(0, -rawNetPoisha);

    const openClaimsPoisha = claims
      .filter((c) => c.courierProvider === provider && c.status !== 'rejected' && c.status !== 'settled')
      .reduce((s, c) => s + c.claimAmountPoisha, 0);

    return {
      provider,
      providerLabelBn: COURIER_PROVIDER_META[provider].bn,
      providerLabelEn: COURIER_PROVIDER_META[provider].en,
      totalParcelsSent,
      inTransitParcels,
      deliveredParcels,
      returnedParcels,
      settledParcels,
      inTransitCodPoisha,
      deliveredCollectableCodPoisha,
      totalCourierFeesPoisha: effectiveFeesPoisha,
      totalAdjustmentsPoisha,
      totalReceivedPoisha,
      netReceivablePoisha,
      overpaymentCreditPoisha,
      shortPaymentTotalPoisha,
      openClaimsPoisha,
    };
  });

  const totals = summaries.reduce(
    (acc, item) => ({
      totalParcelsSent: acc.totalParcelsSent + item.totalParcelsSent,
      inTransitCodPoisha: acc.inTransitCodPoisha + item.inTransitCodPoisha,
      deliveredCollectableCodPoisha:
        acc.deliveredCollectableCodPoisha + item.deliveredCollectableCodPoisha,
      totalCourierFeesPoisha: acc.totalCourierFeesPoisha + item.totalCourierFeesPoisha,
      totalAdjustmentsPoisha: acc.totalAdjustmentsPoisha + item.totalAdjustmentsPoisha,
      totalReceivedPoisha: acc.totalReceivedPoisha + item.totalReceivedPoisha,
      netReceivablePoisha: acc.netReceivablePoisha + item.netReceivablePoisha,
      overpaymentCreditPoisha:
        acc.overpaymentCreditPoisha + (item.overpaymentCreditPoisha ?? 0),
    }),
    {
      totalParcelsSent: 0,
      inTransitCodPoisha: 0,
      deliveredCollectableCodPoisha: 0,
      totalCourierFeesPoisha: 0,
      totalAdjustmentsPoisha: 0,
      totalReceivedPoisha: 0,
      netReceivablePoisha: 0,
      overpaymentCreditPoisha: 0,
    }
  );

  return { providers: summaries, totals };
}

export function recordManualVendorLedgerEntry(
  ctx: ActorSecurityContext,
  input: {
    vendorId: string;
    orderNo?: string | null;
    escrowBucket: EscrowBucket;
    direction: 'credit' | 'debit';
    amountPoisha: Poisha;
    descriptionBn: string;
    referenceNo?: string | null;
    paymentMethodBn?: string | null;
    proofUrl?: string | null;
    noteBn?: string | null;
    eventTimestamp?: string;
    holdDays?: number;
  }
): {
  success: boolean;
  errorBn?: string;
  entry?: ImmutableVendorLedgerRecord;
  balance?: VendorEscrowBalance;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ম্যানুয়াল ভেন্ডর লেজার এন্ট্রি করতে পারবেন।',
    };
  }
  if (!Number.isSafeInteger(input.amountPoisha) || input.amountPoisha <= 0) {
    return {
      success: false,
      errorBn: 'টাকার পরিমাণ অবশ্যই ০-এর বেশি পূর্ণ সংখ্যা (পয়সা) হতে হবে।',
    };
  }
  if (!input.descriptionBn || input.descriptionBn.trim().length < 3) {
    return {
      success: false,
      errorBn: 'লেজার এন্ট্রির বিবরণ কমপক্ষে ৩ অক্ষরে লিখুন।',
    };
  }

  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();
  const erpState = readErpState();
  const vendor = p4bStore.vendors.find((v) => v.vendorId === input.vendorId);
  if (!vendor) {
    return { success: false, errorBn: 'ভেন্ডর খুঁজে পাওয়া যায়নি।' };
  }

  const nowIso = new Date().toISOString();
  const eventIso =
    input.eventTimestamp && Number.isFinite(Date.parse(input.eventTimestamp))
      ? new Date(input.eventTimestamp).toISOString()
      : nowIso;
  const signedAmount =
    input.direction === 'debit' ? -input.amountPoisha : input.amountPoisha;

  const orderNoTrimmed = input.orderNo?.trim() || null;
  if (orderNoTrimmed) {
    const existsOrder = erpState.orders.some(
      (o) => o.orderNo.toUpperCase() === orderNoTrimmed.toUpperCase()
    );
    if (!existsOrder) {
      return {
        success: false,
        errorBn: `অর্ডার নম্বর "${orderNoTrimmed}" সিস্টেমে পাওয়া যায়নি।`,
      };
    }
  }

  const holdDays =
    input.holdDays ??
    vendor.escrowHoldDaysOverride ??
    erpState.siteSettings.globalEscrowHoldDays ??
    7;

  const entry: ImmutableVendorLedgerRecord = {
    id: `vled-man-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    vendorId: vendor.vendorId,
    vendorCode: vendor.vendorCode,
    orderItemId: null,
    orderNo: orderNoTrimmed,
    entryType: 'MANUAL_ADJUSTMENT',
    escrowBucket: input.escrowBucket,
    amountPoisha: signedAmount,
    deliveredAt: input.escrowBucket === 'locked' ? eventIso : null,
    maturesAt:
      input.escrowBucket === 'locked'
        ? calculateMaturityTimestamp(eventIso, Math.max(0, holdDays))
        : null,
    descriptionBn: input.descriptionBn.trim(),
    referenceNo: input.referenceNo?.trim() || null,
    paymentMethodBn: input.paymentMethodBn?.trim() || null,
    proofUrl: input.proofUrl?.trim() || null,
    noteBn: input.noteBn?.trim() || null,
    eventTimestamp: eventIso,
    recordedByUsername: ctx.username,
    createdAt: eventIso,
  };

  p4bStore.vendorLedger.unshift(entry);
  const vendorEntries = p4bStore.vendorLedger.filter(
    (e) => e.vendorId === vendor.vendorId
  );
  const balance = computeVendorBalanceWithPayouts(vendor.vendorId, vendorEntries, p4bStore.payoutRequests);
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'MANUAL_VENDOR_LEDGER_RECORDED',
    targetType: 'system',
    targetId: entry.id,
    summaryBn: `ভেন্ডর ${vendor.businessNameBn} (${vendor.vendorCode})-এর "${input.escrowBucket}" বাকেটে ম্যানুয়াল ${input.direction === 'debit' ? 'কর্তন' : 'যোগ'} ৳${input.amountPoisha / 100}${orderNoTrimmed ? ` (অর্ডার ${orderNoTrimmed})` : ''} — ${entry.descriptionBn}`,
    metadata: {
      vendorId: vendor.vendorId,
      ...(orderNoTrimmed ? { orderNo: orderNoTrimmed } : {}),
      escrowBucket: input.escrowBucket,
      direction: input.direction,
      amountPoisha: input.amountPoisha,
      referenceNo: entry.referenceNo,
      proofUrl: entry.proofUrl,
    },
  });

  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);
  return { success: true, entry, balance };
}

export function adminDirectVendorSettlement(
  ctx: ActorSecurityContext,
  input: {
    vendorId: string;
    requestedAmountPoisha: Poisha;
    feePoisha?: Poisha;
    payoutMethodBn: string;
    payoutAccountNo: string;
    senderAccountNo?: string | null;
    paymentTrxId: string;
    proofUrl?: string | null;
    noteBn?: string | null;
    paidAt?: string;
    creditAndSettleIfInsufficient?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  payout?: VendorPayoutRequestRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন সরাসরি ভেন্ডর পেমেন্ট নিষ্পত্তি করতে পারবেন।',
    };
  }
  if (!Number.isSafeInteger(input.requestedAmountPoisha) || input.requestedAmountPoisha <= 0) {
    return {
      success: false,
      errorBn: 'পরিশোধের পরিমাণ অবশ্যই ০-এর বেশি পূর্ণ সংখ্যা (পয়সা) হতে হবে।',
    };
  }
  const feePoisha = input.feePoisha ?? 0;
  if (!Number.isSafeInteger(feePoisha) || feePoisha < 0) {
    return {
      success: false,
      errorBn: 'লেনদেন চার্জ ঋণাত্মক হতে পারবে না।',
    };
  }
  if (feePoisha >= input.requestedAmountPoisha) {
    return { success: false, errorBn: 'পেআউট চার্জ পরিশোধের পরিমাণের চেয়ে কম হতে হবে।' };
  }
  if (!input.paymentTrxId || input.paymentTrxId.trim().length < 3) {
    return {
      success: false,
      errorBn: 'প্রমাণ হিসেবে TrxID বা ব্যাংক রেফারেন্স (কমপক্ষে ৩ অক্ষর) দিন।',
    };
  }

  const p4bStore = readPhase4BStore();
  const adminStore = readAdminStore();
  if (vendorPayoutTrxAlreadyPaid(p4bStore.payoutRequests, input.vendorId, input.paymentTrxId)) {
    return { success: false, errorBn: 'এই ভেন্ডরের জন্য TrxID ইতিমধ্যে পরিশোধিত পেআউটে ব্যবহৃত হয়েছে।' };
  }
  const vendor = p4bStore.vendors.find((v) => v.vendorId === input.vendorId);
  if (!vendor) {
    return { success: false, errorBn: 'ভেন্ডর খুঁজে পাওয়া যায়নি।' };
  }

  const paidIso =
    input.paidAt && Number.isFinite(Date.parse(input.paidAt))
      ? new Date(input.paidAt).toISOString()
      : new Date().toISOString();

  const entries = p4bStore.vendorLedger.filter((e) => e.vendorId === vendor.vendorId);
  const bal = computeVendorEscrowBalance(vendor.vendorId, entries);

  if (input.requestedAmountPoisha > bal.withdrawablePoisha) {
    if (!input.creditAndSettleIfInsufficient) {
      return {
        success: false,
        errorBn: `উত্তোলনযোগ্য ব্যালেন্স (৳${bal.withdrawablePoisha / 100}) পর্যাপ্ত নয়। স্বতন্ত্র/অগ্রিম পরিশোধ হিসেবে রেকর্ড করতে "অটো-ক্রেডিটসহ পরিশোধ" বিকল্পটি চালু করুন অথবা আগে ম্যানুয়াল লেজারে পাওনা যোগ করুন।`,
      };
    }
    const shortfall = input.requestedAmountPoisha - bal.withdrawablePoisha;
    p4bStore.vendorLedger.unshift({
      id: `vled-adv-${Date.now()}-${cryptoRandomInt(100, 999)}`,
      vendorId: vendor.vendorId,
      vendorCode: vendor.vendorCode,
      orderItemId: null,
      orderNo: null,
      entryType: 'MANUAL_ADJUSTMENT',
      escrowBucket: 'available',
      amountPoisha: shortfall,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: `সরাসরি পেমেন্টের বিপরীতে স্বতন্ত্র/অগ্রিম পাওনা সমন্বয় (${input.paymentTrxId.trim()})${input.noteBn ? ` — ${input.noteBn.trim()}` : ''}`,
      referenceNo: input.paymentTrxId.trim(),
      paymentMethodBn: input.payoutMethodBn.trim(),
      proofUrl: input.proofUrl?.trim() || null,
      noteBn: input.noteBn?.trim() || null,
      eventTimestamp: paidIso,
      recordedByUsername: ctx.username,
      createdAt: paidIso,
    });
  }

  const payoutId = `pay-dir-${Date.now()}-${cryptoRandomInt(100, 999)}`;
  const disbursedEntryId = `vled-paid-${Date.now()}-${cryptoRandomInt(100, 999)}`;
  const netPaidPoisha = Math.max(0, input.requestedAmountPoisha - feePoisha);

  p4bStore.vendorLedger.unshift({
    id: disbursedEntryId,
    vendorId: vendor.vendorId,
    vendorCode: vendor.vendorCode,
    orderItemId: null,
    orderNo: null,
    entryType: 'PAYOUT_DISBURSED',
    payoutId,
    escrowBucket: 'available',
    amountPoisha: -input.requestedAmountPoisha,
    deliveredAt: null,
    maturesAt: null,
    descriptionBn: `সরাসরি পেআউট সম্পন্ন (${input.payoutMethodBn.trim()} · TrxID: ${input.paymentTrxId.trim()}, মোট: ৳${input.requestedAmountPoisha / 100}, চার্জ: ৳${feePoisha / 100}, নিট: ৳${netPaidPoisha / 100})।`,
    referenceNo: input.paymentTrxId.trim(),
    paymentMethodBn: input.payoutMethodBn.trim(),
    proofUrl: input.proofUrl?.trim() || null,
    noteBn: input.noteBn?.trim() || null,
    eventTimestamp: paidIso,
    recordedByUsername: ctx.username,
    createdAt: paidIso,
  });

  const payout: VendorPayoutRequestRecord = {
    payoutId,
    vendorId: vendor.vendorId,
    vendorCode: vendor.vendorCode,
    vendorNameBn: vendor.businessNameBn,
    requestedAmountPoisha: input.requestedAmountPoisha,
    payoutMethodBn: input.payoutMethodBn.trim() || vendor.payoutMethodBn,
    payoutAccountNo: input.payoutAccountNo.trim() || vendor.payoutAccountNo,
    status: 'paid',
    holdLedgerEntryId: disbursedEntryId,
    rejectionReasonBn: null,
    paymentTrxId: input.paymentTrxId.trim(),
    proofUrl: input.proofUrl?.trim() || null,
    requestedByUsername: ctx.username,
    requestedAt: paidIso,
    resolvedAt: paidIso,
    feePoisha,
    netPaidPoisha,
    senderAccountNo: input.senderAccountNo?.trim() || null,
    noteBn: input.noteBn?.trim() || null,
    entryType: 'direct_settlement',
  };

  p4bStore.payoutRequests.unshift(payout);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'VENDOR_PAYOUT_MARK_PAID',
    targetType: 'system',
    targetId: payout.payoutId,
    summaryBn: `ভেন্ডর ${vendor.businessNameBn} (${vendor.vendorCode})-কে সরাসরি পেআউট ৳${input.requestedAmountPoisha / 100} পরিশোধ করা হয়েছে (${payout.payoutMethodBn} · TrxID: ${payout.paymentTrxId})।`,
    metadata: {
      payoutId: payout.payoutId,
      vendorId: vendor.vendorId,
      requestedAmountPoisha: payout.requestedAmountPoisha,
      feePoisha,
      netPaidPoisha,
      paymentTrxId: payout.paymentTrxId,
      proofUrl: payout.proofUrl,
      paidAt: paidIso,
      directSettlement: true,
    },
  });

  writePhase4BStore(p4bStore);
  writeAdminStore(adminStore);

  postSupplierSettlementDisbursedJournal({
    payoutId: payout.payoutId,
    vendorId: payout.vendorId,
    disbursedAmountPoisha: payout.requestedAmountPoisha,
    settlementTrxRef: payout.paymentTrxId ?? payout.payoutId,
    makerUsername: ctx.username,
    checkerUsername: ctx.username,
    reasonBn: payout.noteBn || `সরাসরি ভেন্ডর পেআউট (${payout.payoutId})।`,
    directSettlement: true,
    selfApprovalOverride: true,
    selfApprovalOverrideReasonBn: `সুপার অ্যাডমিন সরাসরি পেআউট (${payout.payoutId})।`,
  });

  return { success: true, payout };
}


/** Stored design settings with the defaults filled in, so an older store still reads cleanly. */
export function readPrintDesignSettings(): OrderPrintConfig {
  const stored = readPhase4BStore().printConfigV2;
  if (!stored) return DEFAULT_ORDER_PRINT_CONFIG;
  return {
    ...DEFAULT_ORDER_PRINT_CONFIG,
    ...stored,
    layout: { ...DEFAULT_ORDER_PRINT_CONFIG.layout, ...stored.layout },
    typography: { ...DEFAULT_ORDER_PRINT_CONFIG.typography, ...stored.typography },
    fields: { ...DEFAULT_ORDER_PRINT_CONFIG.fields, ...stored.fields },
    packaging: { ...DEFAULT_ORDER_PRINT_CONFIG.packaging, ...stored.packaging },
    courier: stored.courier ?? {},
    financial: { ...DEFAULT_ORDER_PRINT_CONFIG.financial, ...stored.financial },
    export: { ...DEFAULT_ORDER_PRINT_CONFIG.export, ...stored.export },
  };
}

export interface PrintDesignPatch {
  accentHex?: string;
  logoPosition?: 'left' | 'center' | 'right' | 'hidden';
  fontScale?: number;
  boldHeadings?: boolean;
  showBusinessHeader?: boolean;
  showNotes?: boolean;
  showPackaging?: boolean;
  /** Only toggleable keys are accepted; `false` on a locked key is an error, not a silent no-op. */
  fields?: Record<string, boolean>;
  /** Allowlisted label overrides; unknown keys are dropped by the normaliser. */
  labels?: Record<string, string>;
  customFields?: Array<{
    key: string;
    label: string;
    value: string;
    showOnPage1?: boolean;
    showOnPage2?: boolean;
  }>;
  table?: { borderWidthPt?: number; borderHex?: string; rowPaddingPt?: number };
  sectionGapPt?: number;
  vatOnMarginBps?: number;
}

const LOGO_POSITIONS = ['left', 'center', 'right', 'hidden'] as const;

/** Super-admin only. Every change is audited. */
export function updatePrintDesignSettings(
  ctx: ActorSecurityContext,
  patch: PrintDesignPatch,
): { success: boolean; errorBn?: string; config?: OrderPrintConfig } {
  if (ctx.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(ctx)) {
    return { success: false, errorBn: 'শুধুমাত্র সুপার অ্যাডমিন PDF ডিজাইন পরিবর্তন করতে পারবেন।' };
  }
  if (!patch || typeof patch !== 'object') {
    return { success: false, errorBn: 'অবৈধ ডিজাইন অনুরোধ।' };
  }
  const current = readPrintDesignSettings();
  const next: OrderPrintConfig = {
    ...current,
    layout: { ...current.layout },
    typography: { ...current.typography },
    fields: { ...current.fields },
  };
  const changed: string[] = [];

  if (patch.accentHex !== undefined) {
    const hex = normalizeHexColor(patch.accentHex);
    if (!hex) return { success: false, errorBn: 'রঙ #rrggbb ফরম্যাটে হতে হবে।' };
    next.layout.accentHex = hex;
    changed.push('accentHex');
  }
  if (patch.logoPosition !== undefined) {
    if (!LOGO_POSITIONS.includes(patch.logoPosition)) {
      return { success: false, errorBn: 'লোগো পজিশন বৈধ নয়।' };
    }
    next.layout.logoPosition = patch.logoPosition;
    changed.push('logoPosition');
  }
  if (patch.fontScale !== undefined) {
    if (typeof patch.fontScale !== 'number' || patch.fontScale < MIN_FONT_SCALE || patch.fontScale > MAX_FONT_SCALE) {
      return { success: false, errorBn: `ফন্ট স্কেল ${MIN_FONT_SCALE}–${MAX_FONT_SCALE} এর মধ্যে হতে হবে।` };
    }
    next.typography.fontScale = clampFontScale(patch.fontScale);
    changed.push('fontScale');
  }
  if (patch.boldHeadings !== undefined) {
    if (typeof patch.boldHeadings !== 'boolean') return { success: false, errorBn: 'বোল্ড হেডিং মান বৈধ নয়।' };
    next.typography.boldHeadings = patch.boldHeadings;
    changed.push('boldHeadings');
  }
  const sectionKeys = {
    showBusinessHeader: 'showBusinessHeader',
    showNotes: 'showNotes',
    showPackaging: 'showPackaging',
  } as const;
  for (const [patchKey, layoutKey] of Object.entries(sectionKeys)) {
    const value = patch[patchKey as keyof PrintDesignPatch];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') return { success: false, errorBn: 'সেকশন দৃশ্যমানতার মান বৈধ নয়।' };
    next.layout[layoutKey] = value;
    changed.push(patchKey);
  }
  if (patch.fields !== undefined) {
    for (const [key, visible] of Object.entries(patch.fields)) {
      if (typeof visible !== 'boolean') return { success: false, errorBn: 'ফিল্ড দৃশ্যমানতার মান বৈধ নয়।' };
      if (PDF_LOCKED_FIELDS.includes(key)) {
        if (!visible) return { success: false, errorBn: `“${key}” বাধ্যতামূলক ফিল্ড — লুকানো যাবে না।` };
        continue;
      }
      if (!PDF_TOGGLEABLE_FIELDS.includes(key as (typeof PDF_TOGGLEABLE_FIELDS)[number])) {
        return { success: false, errorBn: `অজানা ফিল্ড: ${key}` };
      }
      next.fields[key] = { ...(next.fields[key] ?? { required: false }), visible };
      changed.push(`field:${key}`);
    }
  }

  // Extra design settings live next to the typed config; the renderers read them structurally.
  type Extras = {
    labels?: Record<string, unknown>;
    customFields?: unknown;
    table?: { borderWidthPt?: unknown; borderHex?: unknown; rowPaddingPt?: unknown };
    spacing?: { sectionGapPt?: unknown };
    financial?: Record<string, unknown>;
  };
  const p4bStore = readPhase4BStore();
  const storedExtras = (p4bStore.printConfigV2 ?? {}) as unknown as Extras;
  const resolved = resolvePdfDesign({ ...storedExtras, ...next });

  let labels = resolved.labels;
  if (patch.labels !== undefined) {
    if (typeof patch.labels !== 'object' || patch.labels === null || Array.isArray(patch.labels)) {
      return { success: false, errorBn: 'লেবেল তালিকা বৈধ নয়।' };
    }
    labels = { ...PDF_LABEL_DEFAULTS, ...normalizeLabelOverrides(patch.labels) };
    changed.push('labels');
  }
  let customFields = resolved.customFields;
  if (patch.customFields !== undefined) {
    if (!Array.isArray(patch.customFields)) return { success: false, errorBn: 'কাস্টম ফিল্ড তালিকা বৈধ নয়।' };
    customFields = normalizeCustomFields(patch.customFields);
    changed.push('customFields');
  }
  let table = resolved.table;
  if (patch.table !== undefined) {
    if (typeof patch.table !== 'object' || patch.table === null) {
      return { success: false, errorBn: 'টেবিল সেটিংস বৈধ নয়।' };
    }
    if (patch.table.borderHex !== undefined && !normalizeHexColor(patch.table.borderHex)) {
      return { success: false, errorBn: 'টেবিল বর্ডার রঙ #rrggbb ফরম্যাটে হতে হবে।' };
    }
    for (const key of ['borderWidthPt', 'rowPaddingPt'] as const) {
      const value = patch.table[key];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
        return { success: false, errorBn: 'টেবিল স্পেসিং মান সংখ্যা হতে হবে।' };
      }
    }
    table = resolvePdfDesign({ table: { ...resolved.table, ...patch.table } }).table;
    changed.push('table');
  }
  let sectionGapPt = resolved.sectionGapPt;
  if (patch.sectionGapPt !== undefined) {
    if (typeof patch.sectionGapPt !== 'number' || !Number.isFinite(patch.sectionGapPt)) {
      return { success: false, errorBn: 'সেকশন গ্যাপ সংখ্যা হতে হবে।' };
    }
    sectionGapPt = resolvePdfDesign({ spacing: { sectionGapPt: patch.sectionGapPt } }).sectionGapPt;
    changed.push('sectionGapPt');
  }
  let vatOnMarginBps = resolved.financial.vatOnMarginBps;
  if (patch.vatOnMarginBps !== undefined) {
    if (typeof patch.vatOnMarginBps !== 'number' || !Number.isFinite(patch.vatOnMarginBps)) {
      return { success: false, errorBn: 'VAT হার সংখ্যা হতে হবে।' };
    }
    vatOnMarginBps = resolvePdfDesign({ financial: { vatOnMarginBps: patch.vatOnMarginBps } }).financial
      .vatOnMarginBps;
    changed.push('vatOnMarginBps');
  }

  p4bStore.printConfigV2 = {
    ...next,
    labels,
    customFields,
    table,
    spacing: { sectionGapPt },
    financial: { ...next.financial, vatOnMarginBps },
  } as OrderPrintConfig;
  writePhase4BStore(p4bStore);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'PRINT_DESIGN_UPDATED',
    targetType: 'system',
    targetId: 'print_design_config',
    summaryBn: 'দুই-পৃষ্ঠা PDF ডিজাইন সেটিংস আপডেট করা হয়েছে।',
    metadata: { changed },
  });
  writeAdminStore(adminStore);
  // Return what was stored (including the extra design settings) so the panel can re-render it.
  return { success: true, config: p4bStore.printConfigV2 };
}

export function listCourierConfigs(): CourierConfigRecord[] {
  return readPhase4BStore().courierConfigs ?? [];
}

export function readOrderPackaging(orderNo: string): OrderPackagingRecord | undefined {
  const p4bStore = readPhase4BStore();
  return p4bStore.orderPackagingRecords?.find((r) => r.orderNo === orderNo);
}

const PACKAGING_STATUSES = [
  'pending',
  'processing',
  'packed',
  'ready_for_dispatch',
  'shipped',
] as const;
const PACKAGING_BOOLEAN_KEYS = [
  'productCollected',
  'quantityVerified',
  'variantVerified',
  'qualityChecked',
  'accessoriesIncluded',
  'customerNotesChecked',
  'invoiceIncluded',
  'packagingCompleted',
  'finalInspection',
] as const;

export function updateOrderPackaging(
  ctx: ActorSecurityContext,
  orderNo: string,
  patch: Partial<OrderPackagingRecord>
): { success: boolean; errorBn?: string } {
  if (!hasModulePermission(ctx, 'packaging', 'update')) {
    return { success: false, errorBn: 'প্যাকেজিং তথ্য আপডেট করার অনুমতি নেই।' };
  }
  const trimmedOrderNo = orderNo.trim();
  if (!trimmedOrderNo || trimmedOrderNo.length > 64) {
    return { success: false, errorBn: 'অবৈধ অর্ডার নম্বর।' };
  }
  if (patch.status !== undefined && !(PACKAGING_STATUSES as readonly string[]).includes(patch.status)) {
    return { success: false, errorBn: 'অবৈধ প্যাকেজিং স্ট্যাটাস।' };
  }
  for (const key of PACKAGING_BOOLEAN_KEYS) {
    const value = patch[key];
    if (value !== undefined && typeof value !== 'boolean') {
      return { success: false, errorBn: `অবৈধ মান: ${key}` };
    }
  }
  for (const key of ['packingOfficerUsername', 'qcReviewerUsername', 'financialReviewerUsername'] as const) {
    const value = patch[key];
    if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > 60)) {
      return { success: false, errorBn: `অবৈধ মান: ${key}` };
    }
  }
  if (patch.noteBn !== undefined && (typeof patch.noteBn !== 'string' || patch.noteBn.length > 500)) {
    return { success: false, errorBn: 'নোট সর্বোচ্চ ৫০০ অক্ষরের হতে হবে।' };
  }
  const p4bStore = readPhase4BStore();
  const records = p4bStore.orderPackagingRecords ?? [];
  const index = records.findIndex((r) => r.orderNo === trimmedOrderNo);
  const now = new Date().toISOString();
  if (index === -1) {
    records.push({
      orderNo: trimmedOrderNo,
      status: 'pending',
      productCollected: false,
      quantityVerified: false,
      variantVerified: false,
      qualityChecked: false,
      accessoriesIncluded: false,
      customerNotesChecked: false,
      invoiceIncluded: false,
      packagingCompleted: false,
      finalInspection: false,
      updatedAt: now,
      ...patch,
    });
  } else {
    records[index] = {
      ...records[index]!,
      ...patch,
      updatedAt: now,
    };
  }
  p4bStore.orderPackagingRecords = records;
  writePhase4BStore(p4bStore);
  return { success: true };
}

export function getCourierConfig(provider: CourierProvider): CourierConfigRecord | undefined {
  const p4bStore = readPhase4BStore();
  return p4bStore.courierConfigs?.find((c) => c.provider === provider);
}

const COURIER_PROVIDERS: readonly CourierProvider[] = ['manual', 'steadfast', 'pathao', 'redx', 'bd_post'];
const COURIER_API_MODES = ['none', 'manual', 'rest', 'webhook'] as const;
const MAX_COURIER_LOGO_BYTES = 64 * 1024;

function isValidDataUrlPng(value: string): boolean {
  if (!value.startsWith('data:image/png;base64,')) return false;
  const base64 = value.slice('data:image/png;base64,'.length);
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) return false;
  return Math.floor((base64.length * 3) / 4) <= MAX_COURIER_LOGO_BYTES;
}

function isValidTrackingTemplate(value: string): boolean {
  if (!value.includes('{tracking}')) return false;
  try {
    const url = new URL(value.replace('{tracking}', 'TRACKING'));
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function upsertCourierConfig(
  ctx: ActorSecurityContext,
  provider: CourierProvider,
  patch: Partial<CourierConfigRecord>
): { success: boolean; errorBn?: string } {
  if (ctx.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(ctx)) {
    return { success: false, errorBn: 'Only super admin can modify courier configuration.' };
  }
  if (!COURIER_PROVIDERS.includes(provider)) {
    return { success: false, errorBn: 'অবৈধ কুরিয়ার প্রোভাইডার।' };
  }
  if (patch.labelBn !== undefined && (patch.labelBn.trim().length < 1 || patch.labelBn.trim().length > 60)) {
    return { success: false, errorBn: 'কুরিয়ারের নাম ১–৬০ অক্ষরের হতে হবে।' };
  }
  if (patch.labelEn !== undefined && (patch.labelEn.trim().length < 1 || patch.labelEn.trim().length > 60)) {
    return { success: false, errorBn: 'Courier label must be 1–60 characters.' };
  }
  if (patch.trackingUrlTemplate !== undefined) {
    const template = patch.trackingUrlTemplate.trim();
    if (template && (template.length > 300 || !isValidTrackingTemplate(template))) {
      return { success: false, errorBn: 'ট্র্যাকিং URL অবশ্যই https:// এবং {tracking} প্লেসহোল্ডারসহ হতে হবে।' };
    }
  }
  if (patch.logoDataUrl !== undefined && patch.logoDataUrl !== '' && !isValidDataUrlPng(patch.logoDataUrl)) {
    return { success: false, errorBn: 'লোগো PNG ডেটা-URL হতে হবে (সর্বোচ্চ ৬৪ কেবি)।' };
  }
  if (patch.apiMode !== undefined && !(COURIER_API_MODES as readonly string[]).includes(patch.apiMode)) {
    return { success: false, errorBn: 'অবৈধ API মোড।' };
  }
  for (const key of ['credentialKeyNames', 'serviceTypesBn', 'requiredFieldsBn', 'optionalFieldsBn'] as const) {
    const list = patch[key];
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.length > 20 || list.some((item) => typeof item !== 'string' || item.length > 60)) {
      return { success: false, errorBn: `অবৈধ তালিকা: ${key} (সর্বোচ্চ ২০টি, প্রতিটি ৬০ অক্ষর)` };
    }
  }
  if (patch.isActive !== undefined && typeof patch.isActive !== 'boolean') {
    return { success: false, errorBn: 'অবৈধ isActive মান।' };
  }
  const p4bStore = readPhase4BStore();
  const configs = p4bStore.courierConfigs ?? [];
  const index = configs.findIndex((c) => c.provider === provider);
  const now = new Date().toISOString();
  if (index === -1) {
    configs.push({
      provider,
      labelBn: provider,
      labelEn: provider,
      serviceTypesBn: [],
      requiredFieldsBn: [],
      optionalFieldsBn: [],
      apiMode: 'none',
      credentialKeyNames: [],
      isActive: true,
      updatedAt: now,
      updatedByUsername: ctx.username,
      ...patch,
    });
  } else {
    configs[index] = {
      ...configs[index]!,
      ...patch,
      updatedAt: now,
      updatedByUsername: ctx.username,
    };
  }
  p4bStore.courierConfigs = configs;
  writePhase4BStore(p4bStore);
  return { success: true };
}

const MAX_PRINT_SNAPSHOTS = 500;

export interface PrintSnapshotEntry {
  orderNo: string;
  copyType: 'customer' | 'full' | 'reprint';
  fileName: string;
  sha256: string;
  snapshot: unknown;
  auditLogId?: string;
}

/** Writes a whole batch in one store read/write, so a 50-order export does not rewrite 50 times. */
export function recordPrintSnapshots(ctx: ActorSecurityContext, entries: PrintSnapshotEntry[]): void {
  if (!entries.length) return;
  const p4bStore = readPhase4BStore();
  const snapshots = p4bStore.printSnapshots ?? [];
  const now = new Date().toISOString();
  const versions = { ...(p4bStore.printSnapshotVersions ?? {}) };
  for (const record of snapshots) versions[record.orderNo] = Math.max(versions[record.orderNo] ?? 0, record.version);
  for (const entry of entries) {
    const version = (versions[entry.orderNo] ?? 0) + 1;
    versions[entry.orderNo] = version;
    snapshots.push({
      snapshotId: `snap-${crypto.randomBytes(8).toString('hex')}`,
      orderNo: entry.orderNo,
      version,
      copyType: entry.copyType,
      fileName: entry.fileName,
      sha256: entry.sha256,
      snapshotJson: entry.snapshot,
      createdByUsername: ctx.username,
      createdAt: now,
      ...(entry.auditLogId ? { auditLogId: entry.auditLogId } : {}),
    });
  }
  p4bStore.printSnapshotVersions = versions;
  p4bStore.printSnapshots = hasDurableRuntimeContext() ? snapshots.slice(-MAX_PRINT_SNAPSHOTS) : snapshots;
  requirePrintArchive();
  writePhase4BStore(p4bStore);
}

export function recordPrintSnapshot(
  ctx: ActorSecurityContext,
  orderNo: string,
  copy: 'customer' | 'full' | 'reprint',
  fileName: string,
  sha256: string,
  snapshot: unknown,
  auditLogId?: string
): void {
  recordPrintSnapshots(ctx, [{ orderNo, copyType: copy, fileName, sha256, snapshot, auditLogId }]);
}

export function listPrintSnapshots(orderNo?: string): PrintSnapshotRecord[] {
  const p4bStore = readPhase4BStore();
  const snapshots = p4bStore.printSnapshots ?? [];
  if (orderNo) {
    return snapshots.filter((s) => s.orderNo === orderNo);
  }
  return snapshots;
}

