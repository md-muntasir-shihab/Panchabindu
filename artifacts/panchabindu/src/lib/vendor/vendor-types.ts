// src/lib/vendor/vendor-types.ts
// Client mirror of the server-side vendor workspace DTOs
// (artifacts/api-server/imported/src/lib/vendor/vendor-workspace-service.ts).
// All money is integer poisha; nothing here contains platform margin or profit.

export interface VendorCapabilityFlags {
  canCreateProduct: boolean;
  canEditProduct: boolean;
  canChangeProductStatus: boolean;
  canSubmitConsignmentLot: boolean;
  canSubmitPriceProposal: boolean;
  canRequestPayout: boolean;
  canEditProfile: boolean;
  canEditPayoutProfile: boolean;
  canSubmitOnboardingAnswers: boolean;
  maxActiveProducts: number;
}

export interface VendorVisibilityFlags {
  canViewOrders: boolean;
  canViewReturns: boolean;
  canViewEarningsLedger: boolean;
  canViewCommissionDetails: boolean;
  canViewPayoutHistory: boolean;
  canViewStockHistory: boolean;
  canViewApprovedReviews: boolean;
  canViewPerformanceScorecard: boolean;
}

export interface VendorProfileDTO {
  vendorCode: string;
  businessNameBn: string;
  businessNameEn: string;
  ownerNameBn: string;
  contactPhone: string;
  payoutMethodBn: string;
  payoutAccountMasked: string;
  status: string;
  escrowHoldDaysOverride: number | null;
  joinedAt: string;
  onboardingAnsweredCount: number;
  onboardingTotalQuestions: number;
  onboardingAnswers: Array<{ key: string; questionBn: string; answer: string }>;
  /** Null until the vendor confirms the admin-recorded agreement. */
  onboardingApprovedAt?: string | null;
  onboardingApprovedBy?: string | null;
  restrictionNoteBn: string | null;
}

export interface VendorVariantDTO {
  variantId: string;
  publicSku: string;
  titleBn: string;
  titleEn: string;
  attributes: Record<string, string>;
  imageUrl: string | null;
  supplierCostPoisha: number;
  supplierPayablePoisha: number;
  salePricePoisha: number;
  weightGrams: number;
  stockAvailable: number;
  stockReserved: number;
  stockInTransit: number;
  lowStock: boolean;
}

export interface VendorProductDTO {
  productId: string;
  nameBn: string;
  nameEn: string;
  slug: string;
  categoryId: string;
  categoryNameBn: string;
  categoryNameEn: string;
  status: 'draft' | 'active' | 'archived';
  images: string[];
  descriptionBn: string;
  descriptionEn: string;
  specs: Array<{ labelBn: string; labelEn: string; valueBn: string; valueEn: string }>;
  isFreeDelivery: boolean;
  lowStockThreshold: number;
  leadTimeDays: number;
  totalSoldCount: number;
  totalReturnedCount: number;
  ratingAvgBp: number;
  reviewCount: number;
  createdAt: string | null;
  updatedAt: string | null;
  variants: VendorVariantDTO[];
}

export interface VendorOrderDTO {
  orderNo: string;
  status: string;
  paymentStatus: string;
  deliveryMethod: string;
  courierProvider: string | null;
  consignmentId: string | null;
  trackingCode: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  districtNameBn: string;
  upazilaNameBn: string;
  createdAt: string;
  lines: Array<{
    productNameBn: string;
    productNameEn: string;
    variantTitleBn: string;
    variantTitleEn: string;
    publicSku: string;
    quantity: number;
    supplierPayablePoisha: number;
  }>;
  lineCount: number;
  unitCount: number;
  supplierPayablePoisha: number;
}

export interface VendorLedgerEntryDTO {
  id: string;
  entryType: string;
  escrowBucket: string;
  amountPoisha: number;
  orderNo: string | null;
  descriptionBn: string;
  referenceNo: string | null;
  paymentMethodBn: string | null;
  proofUrl: string | null;
  noteBn: string | null;
  createdAt: string;
  maturesAt: string | null;
}

export interface VendorPayoutDTO {
  payoutId: string;
  requestedAmountPoisha: number;
  feePoisha: number;
  netPaidPoisha: number;
  payoutMethodBn: string;
  payoutAccountMasked: string;
  status: string;
  rejectionReasonBn: string | null;
  paymentTrxId: string | null;
  proofUrl: string | null;
  noteBn: string | null;
  entryType: string | null;
  requestedAt: string;
  resolvedAt: string | null;
}

export interface VendorLotDTO {
  lotId: string;
  lotCode: string;
  productNameBn: string;
  variantTitleBn: string;
  publicSku: string;
  dispatchedQty: number;
  qcAcceptedQty: number | null;
  qcRejectedQty: number | null;
  unitSupplierCostPoisha: number;
  totalValuePoisha: number;
  challanRef: string;
  status: string;
  noteBn: string;
  qcProofUrl: string | null;
  dispatchedAt: string;
  receivedAt: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface VendorApprovedReviewDTO {
  reviewId: string;
  productId: string;
  productNameBn: string;
  productNameEn: string;
  reviewerLabel: string;
  rating: number;
  comment: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export interface VendorProposalDTO {
  proposalId: string;
  publicSku: string;
  productNameBn: string;
  currentSupplierCostPoisha: number;
  currentSalePricePoisha: number;
  proposedSupplierCostPoisha: number;
  proposedSalePricePoisha: number;
  reasonBn: string;
  status: string;
  createdAt: string;
  reviewedAt: string | null;
}

export interface VendorScorecardDTO {
  activeProductsCount: number;
  totalUnitsSold: number;
  totalUnitsReturned: number;
  returnRateBp: number;
  supplierFaultReturnCount: number;
  grossSalesPoisha: number;
  netVendorPayablePoisha: number;
  averageRatingBp: number;
  slaGrade: 'A+' | 'A' | 'B' | 'C';
}

export interface VendorRequestDTO {
  requestId: string;
  kind: 'profile_update' | 'onboarding_update';
  status: 'pending_review' | 'approved' | 'rejected';
  payload: Record<string, unknown>;
  requestedAt: string;
  reviewedAt: string | null;
  reviewNoteBn: string | null;
}

// ============================================================================
// PER-PRODUCT COMMISSION HISTORY
// Mirrors artifacts/api-server/imported/src/lib/vendor/vendor-commission-core.ts
// Every money field is integer poisha; commission is the platform's cut on a
// line (sale value − vendor payable) taken from the checkout snapshot.
// ============================================================================

export type CommissionEscrowStage = 'pending' | 'locked' | 'available' | 'reversed';

export interface VendorCommissionEntryDTO {
  entryId: string;
  vendorId?: string;
  orderNo: string;
  orderStatus: string;
  paymentStatus: string;
  orderedAt: string;
  deliveredAt: string | null;
  productId: string;
  productNameBn: string;
  productNameEn: string;
  variantId: string;
  variantTitleBn: string;
  variantTitleEn: string;
  publicSku: string;
  quantity: number;
  unitSalePricePoisha: number;
  lineSubtotalPoisha: number;
  lineDiscountPoisha: number;
  netSalePoisha: number;
  commissionBp: number;
  unitPlatformFeePoisha: number;
  effectiveCommissionBp: number;
  commissionPoisha: number;
  payablePoisha: number;
  grossPayablePoisha: number;
  returnedQuantity: number;
  returnDebitPoisha: number;
  returnFaultBn: string | null;
  vendorCostPoisha: number;
  escrowStage: CommissionEscrowStage;
  escrowBucket: string | null;
  escrowLedgerEntryId: string | null;
  maturesAt: string | null;
  payoutIds: string[];
  settledPoisha: number;
  settledAt: string | null;
}

export interface VendorCommissionTotalsDTO {
  entries: number;
  units: number;
  grossSalePoisha: number;
  discountPoisha: number;
  netSalePoisha: number;
  commissionPoisha: number;
  effectiveCommissionBp: number;
  payablePoisha: number;
  settledPoisha: number;
  unsettledPoisha: number;
  returnDebitPoisha: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
}

export interface VendorCommissionMonthDTO {
  month: string;
  entries: number;
  units: number;
  netSalePoisha: number;
  commissionPoisha: number;
  payablePoisha: number;
  settledPoisha: number;
}

export interface VendorCommissionProductDTO {
  productId: string;
  productNameBn: string;
  productNameEn: string;
  publicSku: string;
  units: number;
  netSalePoisha: number;
  commissionPoisha: number;
  payablePoisha: number;
  lastOrderedAt: string;
}

export interface VendorCommissionHistoryDTO {
  generatedAt: string;
  entries: VendorCommissionEntryDTO[];
  totals: VendorCommissionTotalsDTO;
  months: VendorCommissionMonthDTO[];
  products: VendorCommissionProductDTO[];
  truncated: boolean;
}

export interface AdminVendorCommissionRowDTO {
  vendorId: string;
  vendorCode: string;
  businessNameBn: string;
  status: string;
  entries: number;
  units: number;
  netSalePoisha: number;
  commissionPoisha: number;
  effectiveCommissionBp: number;
  payablePoisha: number;
  settledPoisha: number;
  unsettledPoisha: number;
  returnDebitPoisha: number;
  lastOrderAt: string | null;
}

export interface AdminVendorCommissionHistoryDTO extends VendorCommissionHistoryDTO {
  vendors: AdminVendorCommissionRowDTO[];
  globalDefaultCommissionBp: number;
}

export interface VendorLockedEscrowItemDTO {
  orderNo: string;
  originalLockedPoisha: number;
  alreadyUnlockedPoisha: number;
  remainingLockedPoisha: number;
  deliveredAt: string | null;
  maturesAt: string | null;
  remainingMs: number;
  remainingDays: number;
  isPastMaturity: boolean;
  requiresRemittance: boolean;
  collectionStatus: 'cod_remitted' | 'cod_awaiting_remittance' | 'prepaid_verified' | 'prepaid_unverified';
  status: 'ready_to_release' | 'in_hold_countdown' | 'awaiting_remittance' | 'blocked';
  blockerCode: string | null;
  blockerBn: string | null;
  blockerEn: string | null;
  courierProvider: string | null;
}

export interface VendorLockedEscrowDiagnosticsDTO {
  totalLockedOrders: number;
  readyCount: number;
  readyAmountPoisha: number;
  countdownCount: number;
  countdownAmountPoisha: number;
  awaitingRemittanceCount: number;
  awaitingRemittanceAmountPoisha: number;
  blockedCount: number;
  blockedAmountPoisha: number;
  overdueAwaitingRemittanceCount: number;
  overdueAwaitingRemittanceAmountPoisha: number;
  items: VendorLockedEscrowItemDTO[];
}

export interface VendorWorkspaceDTO {
  profile: VendorProfileDTO;
  capabilities: VendorCapabilityFlags;
  visibility?: VendorVisibilityFlags;
  escrow: {
    pendingPoisha: number;
    lockedPoisha: number;
    availablePoisha: number;
    payoutHoldPoisha: number;
    clawbackDebtPoisha: number;
    withdrawablePoisha: number;
    totalEarnedPoisha: number;
    totalPaidPoisha: number;
    totalOwedPoisha: number;
  };
  lockedEscrowDiagnostics?: VendorLockedEscrowDiagnosticsDTO;
  counters: {
    activeProducts: number;
    draftProducts: number;
    lowStockVariants: number;
    pendingLots: number;
    pendingProposals: number;
    pendingPayouts: number;
    openOrders: number;
    openSupportTickets: number;
    approvedReviews: number;
  };
  products: VendorProductDTO[];
  orders: VendorOrderDTO[];
  returns: Array<{ returnId: string; orderNo: string; faultType: string; quantity: number; vendorDebitPoisha: number; restockQuantity: number; createdAt: string }>;
  ledger: VendorLedgerEntryDTO[];
  commissionHistory: VendorCommissionHistoryDTO;
  payouts: VendorPayoutDTO[];
  lots: VendorLotDTO[];
  proposals: VendorProposalDTO[];
  approvedReviews: VendorApprovedReviewDTO[];
  scorecard: VendorScorecardDTO | null;
  selfServiceRequests: VendorRequestDTO[];
  categories: Array<{ id: string; nameBn: string; nameEn: string }>;
  rules: {
    minPayoutRequestPoisha: number;
    globalEscrowHoldDays: number;
    globalDefaultCommissionBp: number;
    onboardingQuestions: Array<{ key: string; questionBn: string }>;
  };
  generatedAt: string;
}

export interface VendorWorkspaceResponse {
  success: boolean;
  csrfToken?: string;
  workspace?: VendorWorkspaceDTO;
  errorBn?: string;
}

// ---------------------------------------------------------------------------
// Admin control surface mirror
// ---------------------------------------------------------------------------

export interface AdminVendorRowDTO {
  vendorId: string;
  vendorCode: string;
  businessNameBn: string;
  businessNameEn: string;
  ownerNameBn: string;
  contactPhone: string;
  status: string;
  escrowHoldDaysOverride: number | null;
  payoutMethodBn: string;
  payoutAccountNo: string;
  createdAt: string;
  capabilities: VendorCapabilityFlags;
  visibility?: VendorVisibilityFlags;
  restrictionNoteBn: string | null;
  balance: {
    pendingPoisha: number;
    lockedPoisha: number;
    availablePoisha: number;
    payoutHoldPoisha: number;
    clawbackDebtPoisha: number;
    withdrawablePoisha: number;
  };
  totalEarnedPoisha?: number;
  totalPaidPoisha?: number;
  totalOwedPoisha?: number;
  activeProducts: number;
  totalProducts: number;
  pendingRequests: number;
  pendingPayouts: number;
  linkedUsers: Array<{
    userId: string;
    username: string;
    email?: string | null;
    phone?: string | null;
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
  pendingPoisha: number;
  lockedPoisha: number;
  availablePoisha: number;
  payoutHoldPoisha: number;
  clawbackDebtPoisha: number;
  withdrawablePoisha: number;
  totalEarnedPoisha: number;
  totalPaidPoisha: number;
  totalOwedPoisha: number;
  outstandingPayoutRequestsPoisha: number;
  totalCommissionPoisha: number;
  totalNetSalesPoisha: number;
  totalReturnDebitPoisha: number;
  totalReturnCount: number;
  totalConsignmentLots: number;
  pendingStockLots: number;
  pendingStockUnits: number;
  pendingStockValuePoisha: number;
  totalActiveProducts: number;
  totalStoreStockUnits: number;
  vendorInventory?: { activeSkus: number; units: number; costPoisha: number | null };
  orphanedHoldPoisha?: number;
  requestedPoisha?: number;
  approvedPoisha?: number;
  totalStoreStockCostPoisha: number;
  payoutChannelBreakdown: Array<{
    methodBn: string;
    count: number;
    paidPoisha: number;
    feePoisha: number;
  }>;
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

export interface AdminVendorControlSnapshot {
  success: boolean;
  vendors: AdminVendorRowDTO[];
  requests: AdminVendorRequestDTO[];
  capabilityLabels: Array<{
    key: keyof VendorCapabilityFlags;
    labelBn: string;
    labelEn: string;
    hintBn: string;
    hintEn: string;
  }>;
  visibilityLabels?: Array<{
    key: keyof VendorVisibilityFlags;
    labelBn: string;
    labelEn: string;
    hintBn: string;
    hintEn: string;
  }>;
  overviewTotals?: AdminVendorOverviewTotalsDTO;
  globalRules: {
    globalDefaultCommissionBp: number;
    globalEscrowHoldDays: number;
    minPayoutRequestPoisha: number;
  };
  errorBn?: string;
}

// ---------------------------------------------------------------------------
// Admin → vendor payout register (/api/admin/vendor-payouts)
// ---------------------------------------------------------------------------

export type AdminPayoutStatus = 'requested' | 'approved' | 'rejected' | 'paid';

export interface AdminVendorPayoutRowDTO {
  payoutId: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  status: AdminPayoutStatus;
  requestedAmountPoisha: number;
  estimatedFeePoisha: number;
  feePoisha: number;
  netPayablePoisha: number;
  netPaidPoisha: number;
  payoutMethodBn: string;
  payoutAccountMasked: string;
  senderAccountNo: string | null;
  noteBn: string | null;
  entryType: string;
  requestedByUsername: string;
  requestedAt: string;
  resolvedAt: string | null;
  rejectionReasonBn: string | null;
  paymentTrxId: string | null;
  proofUrl: string | null;
  paidByUsername: string | null;
  approvedByUsername: string | null;
  blocksCurrentUser: boolean;
  timeline: Array<{
    at: string;
    eventBn: string;
    eventEn: string;
    actor: string | null;
  }>;
}

export interface AdminVendorPayoutTotalsDTO {
  requestedCount: number;
  requestedPoisha: number;
  approvedCount: number;
  approvedPoisha: number;
  paidCount: number;
  paidPoisha: number;
  rejectedCount: number;
  rejectedPoisha: number;
  totalDisbursedPoisha: number;
  totalOutstandingPoisha: number;
  estimatedFeePoisha: number;
  escrowHeldPoisha: number;
}

export interface AdminVendorPayoutVendorRollupDTO {
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  requestedCount: number;
  paidCount: number;
  paidPoisha: number;
  outstandingPoisha: number;
  totalEarnedPoisha: number;
  totalOwedPoisha: number;
  parcelCount: number;
  lastPaidAt: string | null;
  balance: {
    pendingPoisha: number;
    lockedPoisha: number;
    availablePoisha: number;
    payoutHoldPoisha: number;
    clawbackDebtPoisha: number;
    withdrawablePoisha: number;
  };
}

export interface AdminVendorPayoutRegisterDTO {
  success: boolean;
  rows: AdminVendorPayoutRowDTO[];
  totals: AdminVendorPayoutTotalsDTO;
  vendorRollups: AdminVendorPayoutVendorRollupDTO[];
  methodTotals: Array<{ payoutMethodBn: string; count: number; paidPoisha: number }>;
  minPayoutRequestPoisha: number;
  generatedAt: string;
  errorBn?: string;
}
