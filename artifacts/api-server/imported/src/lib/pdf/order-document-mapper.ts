import type { CustomerSafeSlipPartDTO, InternalSlipPart3DTO, OrderPrintConfig } from '../admin/phase4b-service';
import type { CustomerInvoiceOnlyInput } from './customer-invoice-pdf';
import type { InvoicePage1Input } from './invoice-page1';
import type { InternalReportLine, InternalReportPage2Input } from './internal-report-page2';
import type { PdfDesignSettings } from './design';

/**
 * Maps the role-safe print DTOs produced by `generateOrderPrintSlips` onto the renderers.
 *
 * Reusing that service means the customer page cannot receive a supplier cost, a vendor code or
 * an internal SKU: those fields do not exist on `CustomerSafeSlipPartDTO` at all. Page 2 is built
 * only from `InternalSlipPart3DTO`, which the service already strips for non-super-admin roles —
 * and this module refuses to build it for them as well (defence in depth).
 */

export class Page2RequiresSuperAdminError extends Error {
  constructor() {
    super('Internal Page 2 requires super admin');
    this.name = 'Page2RequiresSuperAdminError';
  }
}

const PROVIDER_LABELS_BN: Record<string, string> = {
  pathao: 'পাঠাও',
  steadfast: 'স্টেডফাস্ট',
  bd_post: 'বাংলাদেশ পোস্ট',
  redx: 'রেডএক্স',
  manual: 'ম্যানুয়াল কুরিয়ার',
};

const PAYMENT_METHOD_LABELS_BN: Record<string, string> = {
  cod: 'ক্যাশ অন ডেলিভারি',
  bkash_manual: 'বিকাশ (ম্যানুয়াল)',
  nagak_manual: 'নগদ (ম্যানুয়াল)',
  nagad_manual: 'নগদ (ম্যানুয়াল)',
  rocket_manual: 'রকেট (ম্যানুয়াল)',
  manual: 'ম্যানুয়াল পেমেন্ট',
  bank: 'ব্যাংক ট্রান্সফার',
  card: 'কার্ড',
};

const PAYMENT_STATUS_LABELS_BN: Record<string, string> = {
  paid: 'পরিশোধিত',
  partial: 'আংশিক পরিশোধিত',
  unpaid: 'বাকি',
  pending: 'অপেক্ষমাণ',
  refunded: 'ফেরত দেওয়া হয়েছে',
  failed: 'ব্যর্থ',
};

function paymentMethodBn(value: string | undefined): string {
  return PAYMENT_METHOD_LABELS_BN[value ?? ''] ?? (value || '—');
}

function paymentStatusBn(value: string | undefined): string {
  return PAYMENT_STATUS_LABELS_BN[value ?? ''] ?? (value || '—');
}

export function courierProviderLabelBn(
  provider: string | undefined,
  config?: OrderPrintConfig,
): string {
  const configured = provider ? config?.courier?.[provider]?.labelBn : undefined;
  if (configured && configured.trim()) return configured.trim();
  return PROVIDER_LABELS_BN[provider ?? ''] ?? (provider || '—');
}

export interface Page1MapOptions {
  design: PdfDesignSettings;
  /** Template checklist from the print design config. */
  packagingChecklistBn: string[];
  footerNoteBn: string;
  trustedTrackingOrigin: string;
  supportEmail?: string;
  /** Pre-fetched item thumbnails, aligned with `slip.items` by index. */
  itemImages?: Array<Uint8Array | undefined>;
  courierConfig?: OrderPrintConfig;
  policies?: InvoicePage1Input['policies'];
}

export function mapSlipToPage1Input(
  slip: CustomerSafeSlipPartDTO,
  options: Page1MapOptions,
): InvoicePage1Input {
  const itemImages = options.itemImages ?? [];
  return {
    orderNo: slip.orderNo,
    ...(slip.invoiceNo ? { invoiceNo: slip.invoiceNo } : {}),
    createdAtIso: slip.createdAt,
    orderStatusBn: slip.orderStatusBn,
    branding: {
      brandNameBn: slip.senderBrandNameBn,
      brandNameEn: slip.senderBrandNameEn,
      supportPhone: slip.senderSupportPhone,
      ...(options.supportEmail ? { supportEmail: options.supportEmail } : {}),
      senderAddressBn: slip.senderAddressBn ?? '',
      senderPostCode: slip.senderPostCode ?? '',
    },
    customer: {
      ...(slip.customerPublicId ? { customerPublicId: slip.customerPublicId } : {}),
      name: slip.customerName,
      phone: slip.customerPhone,
      ...(slip.recipientPhone ? { recipientPhone: slip.recipientPhone } : {}),
      alternatePhone: options.design.showField.customerAlternatePhone ? slip.customerAlternatePhone : undefined,
      email: options.design.showField.customerEmail ? slip.customerEmail : undefined,
      mobileCarrier: options.design.showField.customerCarrier ? slip.customerMobileCarrier : undefined,
      customerTypeBn: options.design.showField.customerType ? slip.customerTypeBn : undefined,
    },
    address: {
      divisionNameBn: slip.divisionNameBn,
      districtNameBn: slip.districtNameBn,
      upazilaNameBn: slip.upazilaNameBn,
      postOffice: slip.postOffice,
      postCode: slip.postCode,
      streetAddress: slip.streetAddress,
      landmark: slip.landmark,
      recipientCity: slip.recipientCity,
      recipientZone: slip.recipientZone,
      recipientArea: slip.recipientArea,
    },
    notesBn: slip.specialInstruction,
    totals: {
      subtotalPoisha: slip.subtotalPoisha,
      productDiscountPoisha: slip.productDiscountPoisha,
      couponDiscountPoisha: slip.couponDiscountPoisha,
      deliveryChargePoisha: slip.deliveryChargePoisha,
      additionalChargePoisha: slip.additionalChargePoisha,
      totalPayablePoisha: slip.totalPayablePoisha,
      advancePaidPoisha: slip.advancePaidPoisha,
      codCollectablePoisha: slip.codCollectablePoisha,
      ...(typeof slip.refundAmountPoisha === 'number' && slip.refundAmountPoisha > 0
        ? { refundAmountPoisha: slip.refundAmountPoisha }
        : {}),
      ...(typeof slip.courierDeductionPoisha === 'number' && slip.courierDeductionPoisha > 0
        ? { courierDeductionPoisha: slip.courierDeductionPoisha }
        : {}),
      ...(typeof slip.netPaidPoisha === 'number' &&
      ((slip.refundAmountPoisha ?? 0) > 0 || (slip.courierDeductionPoisha ?? 0) > 0)
        ? { netPaidPoisha: slip.netPaidPoisha }
        : {}),
      promoCode: slip.promoCode ?? null,
    },
    payment: {
      methodBn: paymentMethodBn(slip.paymentMethod),
      statusBn: paymentStatusBn(slip.paymentStatus),
      ...(slip.paymentStatus ? { statusCode: slip.paymentStatus } : {}),
      reference: slip.paymentReference,
    },
    items: slip.items.map((item, index) => ({
      nameBn: item.productNameBn,
      variantBn: item.variantTitleBn,
      publicSku: item.publicSku,
      quantity: item.quantity,
      unitPricePoisha: item.unitSalePricePoisha,
      lineTotalPoisha: item.lineSubtotalPoisha,
      ...(itemImages[index] ? { imagePng: itemImages[index] } : {}),
    })),
    courier: {
      providerBn: courierProviderLabelBn(slip.courierProvider, options.courierConfig),
      consignmentId: slip.consignmentId,
      trackingCode: slip.trackingCode,
      trackingUrl: slip.trackingUrl,
      trackingUrlTemplate: options.courierConfig?.courier?.[slip.courierProvider]?.trackingUrlTemplate,
      trustedTrackingOrigin: options.trustedTrackingOrigin,
      totalWeightGrams: slip.totalWeightGrams ?? 0,
      bdPostServiceType: slip.bdPostServiceType,
      serviceTypeBn: slip.courierServiceTypeBn,
      parcelTypeBn: slip.parcelTypeBn,
      declaredValuePoisha: slip.bdPostDeclaredValuePoisha,
    },
    policies: {
      returnPolicyBn: slip.returnPolicyBn ?? options.policies?.returnPolicyBn,
      supportInfoBn: slip.supportInfoBn ?? options.policies?.supportInfoBn,
      showPart1Policies: options.policies?.showPart1Policies,
      showPart1PaymentRef: options.policies?.showPart1PaymentRef,
      showCourierDeliveryCharge: options.policies?.showCourierDeliveryCharge,
      showPart2ParcelType: options.policies?.showPart2ParcelType,
    },
    packagingChecklistBn: options.packagingChecklistBn,
    footerNoteBn: options.footerNoteBn,
  };
}

export interface CustomerInvoiceMapOptions {
  design: PdfDesignSettings;
  footerNoteBn: string;
  supportEmail?: string;
  itemImages?: Array<Uint8Array | undefined>;
  policies?: CustomerInvoiceOnlyInput['policies'];
}

export function mapSlipToCustomerInvoiceInput(
  slip: CustomerSafeSlipPartDTO,
  options: CustomerInvoiceMapOptions,
): CustomerInvoiceOnlyInput {
  const itemImages = options.itemImages ?? [];
  return {
    orderNo: slip.orderNo,
    ...(slip.invoiceNo ? { invoiceNo: slip.invoiceNo } : {}),
    createdAtIso: slip.createdAt,
    orderStatusBn: slip.orderStatusBn,
    branding: {
      brandNameBn: slip.senderBrandNameBn,
      brandNameEn: slip.senderBrandNameEn,
      supportPhone: slip.senderSupportPhone,
      supportEmail: options.supportEmail,
      senderAddressBn: slip.senderAddressBn ?? '',
    },
    customer: {
      ...(slip.customerPublicId ? { customerPublicId: slip.customerPublicId } : {}),
      name: slip.customerName,
      phone: slip.customerPhone,
      ...(slip.recipientPhone ? { recipientPhone: slip.recipientPhone } : {}),
      alternatePhone: options.design.showField.customerAlternatePhone ? slip.customerAlternatePhone : undefined,
      email: options.design.showField.customerEmail ? slip.customerEmail : undefined,
      mobileCarrier: options.design.showField.customerCarrier ? slip.customerMobileCarrier : undefined,
      customerTypeBn: options.design.showField.customerType ? slip.customerTypeBn : undefined,
    },
    address: {
      divisionNameBn: slip.divisionNameBn,
      districtNameBn: slip.districtNameBn,
      upazilaNameBn: slip.upazilaNameBn,
      postOffice: slip.postOffice,
      postCode: slip.postCode,
      streetAddress: slip.streetAddress,
      landmark: slip.landmark,
      recipientCity: slip.recipientCity,
      recipientZone: slip.recipientZone,
      recipientArea: slip.recipientArea,
    },
    totalWeightGrams: slip.totalWeightGrams ?? 0,
    notesBn: slip.specialInstruction,
    totals: {
      subtotalPoisha: slip.subtotalPoisha,
      productDiscountPoisha: slip.productDiscountPoisha,
      couponDiscountPoisha: slip.couponDiscountPoisha,
      deliveryChargePoisha: slip.deliveryChargePoisha,
      additionalChargePoisha: slip.additionalChargePoisha,
      totalPayablePoisha: slip.totalPayablePoisha,
      advancePaidPoisha: slip.advancePaidPoisha,
      codCollectablePoisha: slip.codCollectablePoisha,
      ...(typeof slip.refundAmountPoisha === 'number' && slip.refundAmountPoisha > 0
        ? { refundAmountPoisha: slip.refundAmountPoisha }
        : {}),
      ...(typeof slip.courierDeductionPoisha === 'number' && slip.courierDeductionPoisha > 0
        ? { courierDeductionPoisha: slip.courierDeductionPoisha }
        : {}),
      ...(typeof slip.netPaidPoisha === 'number' &&
      ((slip.refundAmountPoisha ?? 0) > 0 || (slip.courierDeductionPoisha ?? 0) > 0)
        ? { netPaidPoisha: slip.netPaidPoisha }
        : {}),
      promoCode: slip.promoCode ?? null,
    },
    payment: {
      methodBn: paymentMethodBn(slip.paymentMethod),
      statusBn: paymentStatusBn(slip.paymentStatus),
      statusCode: slip.paymentStatus,
      reference: slip.paymentReference,
    },
    items: slip.items.map((item, index) => ({
      nameBn: item.productNameBn,
      variantBn: item.variantTitleBn,
      publicSku: item.publicSku,
      quantity: item.quantity,
      unitPricePoisha: item.unitSalePricePoisha,
      lineTotalPoisha: item.lineSubtotalPoisha,
      ...(itemImages[index] ? { imagePng: itemImages[index] } : {}),
    })),
    policies: {
      returnPolicyBn: slip.returnPolicyBn ?? options.policies?.returnPolicyBn,
      supportInfoBn: slip.supportInfoBn ?? options.policies?.supportInfoBn,
      showPart1Policies: options.policies?.showPart1Policies,
      showPart1PaymentRef: options.policies?.showPart1PaymentRef,
    },
    footerNoteBn: options.footerNoteBn,
  };
}

export interface Page2MapOptions {
  roleSlug: string;
  brandNameBn?: string;
  checklistItemsBn: string[];
  orderStatus?: string;
  orderCreatedAt?: string;
  packagingStatusBn?: string;
  holdingPolicyBn?: string;
  activityLog?: Array<{ actionCode: string; summaryBn: string; actorUsername: string; createdAt: string }>;
  transactionInfo?: {
    trxId?: string | null;
    gateway?: string | null;
    amountPoisha?: number;
    refundPoisha?: number;
    verifiedBy?: string | null;
    statusBn?: string;
  };
  courierSettlement?: {
    expectedCodPoisha?: number;
    remittedPoisha?: number;
    shortPaymentPoisha?: number;
    feePoisha?: number;
    settledAt?: string | null;
  };
  courierSettlements?: Array<{
    reference: string; provider: string; expectedCodPoisha: number; remittedPoisha: number;
    feePoisha: number; shortPaymentPoisha: number; adjustmentPoisha?: number;
    settledAt: string; recordedBy: string; note?: string;
  }>;
  refunds?: Array<{
    code: string; amountPoisha: number; status: string; channel: string;
    reference?: string | null; requestedBy: string; approvedBy?: string | null;
    createdAt: string; resolvedAt?: string | null;
  }>;
  qcSignoffs?: {
    packingOfficer?: string | null;
    qcReviewer?: string | null;
    financialReviewer?: string | null;
    completedAt?: string | null;
  };
  sectionVisibility?: InternalReportPage2Input['sectionVisibility'];
}

export function mapSlipToPage2Input(
  slip: InternalSlipPart3DTO | null | undefined,
  options: Page2MapOptions,
): InternalReportPage2Input {
  if (options.roleSlug !== 'super_admin') throw new Page2RequiresSuperAdminError();
  if (!slip) throw new Page2RequiresSuperAdminError();

  const lines: InternalReportLine[] = slip.lines.map((line, index) => ({
    lineNo: line.lineNo ?? index + 1,
    vendorCode: line.vendorCode,
    vendorBusinessName: line.vendorBusinessName,
    vendorId: line.vendorId,
    vendorContactPhone: line.vendorContactPhone,
    vendorPayoutMethodBn: line.vendorPayoutMethodBn,
    weightGrams: line.weightGrams,
    warehouseBinCode: line.warehouseBinCode,
    consignmentLotRef: line.consignmentLotRef,
    internalVendorSku: line.internalVendorSku,
    publicSku: line.publicSku,
    productNameBn: line.productNameBn,
    variantTitleBn: line.variantTitleBn,
    quantity: line.quantity,
    unitSalePricePoisha: line.unitSalePricePoisha,
    lineSaleSubtotalPoisha: line.lineSaleSubtotalPoisha,
    snapSupplierCostPoisha: line.snapSupplierCostPoisha,
    snapSupplierProfitPoisha: line.snapSupplierProfitPoisha,
    snapSupplierPayablePoisha: line.snapSupplierPayablePoisha,
    lineSupplierCostTotalPoisha: line.lineSupplierCostTotalPoisha,
    lineSupplierProfitTotalPoisha: line.lineSupplierProfitTotalPoisha,
    lineSupplierPayableTotalPoisha: line.lineSupplierPayableTotalPoisha,
    snapPlatformMarginPoisha: line.snapPlatformMarginPoisha,
    linePlatformMarginTotalPoisha: line.linePlatformMarginTotalPoisha,
    commissionBp: line.commissionBp,
    allocatedPromoDiscountPoisha: line.allocatedPromoDiscountPoisha,
    lineNetPlatformMarginPoisha: line.lineNetPlatformMarginPoisha,
  }));

  const a = slip.accountingSummary;
  return {
    orderNo: slip.orderNo,
    createdAtIso: slip.createdAt ?? options.orderCreatedAt ?? '',
    orderStatus: slip.orderStatus ?? options.orderStatus,
    orderSource: slip.orderSource,
    callStatus: slip.callStatus,
    callAttempts: slip.callAttempts,
    addressQualityScore: slip.addressQualityScore,
    riskScore: slip.riskScore,
    paymentVerifiedBy: slip.paymentVerifiedBy,
    fraudRiskTierBn: slip.fraudRiskTierBn,
    courierProvider: slip.courierProvider,
    consignmentId: slip.consignmentId,
    trackingCode: slip.trackingCode,
    paymentMethod: slip.paymentMethod,
    paymentStatus: slip.paymentStatus,
    manualPaymentTrxId: slip.manualPaymentTrxId,
    paymentSubmissions: slip.paymentSubmissions,
    customerName: slip.customerName,
    customerPhone: slip.customerPhone,
    customerFullAddressBn: slip.customerFullAddressBn,
    postCode: slip.postCode,
    recipientCity: slip.recipientCity,
    recipientZone: slip.recipientZone,
    totalWeightGrams: slip.totalWeightGrams,
    courierReadinessReady: slip.courierReadinessReady,
    courierMissingSummaryBn: slip.courierMissingSummaryBn,
    printCount: slip.printCount,
    isReprintWarning: slip.isReprintWarning,
    escrowHoldDays: slip.escrowHoldDays,
    estimatedMaturityDaysLabelBn: slip.estimatedMaturityDaysLabelBn,
    internalStaffNote: slip.internalStaffNote,
    packagingStatusBn: options.packagingStatusBn,
    holdingPolicyBn: options.holdingPolicyBn,
    activityLog: options.activityLog,
    transactionInfo: options.transactionInfo,
    courierSettlement: options.courierSettlement,
    courierSettlements: options.courierSettlements,
    refunds: options.refunds,
    qcSignoffs: options.qcSignoffs,
    printedAtIso: slip.printedAtIso,
    qcConfirmation: slip.qcConfirmation
      ? {
          warehouseStaff: slip.qcConfirmation.warehouseStaff ?? null,
          supplierConfirmed: slip.qcConfirmation.supplierConfirmed,
          packingStaff: slip.qcConfirmation.packingOfficer ?? null,
          qcCheckedBy: slip.qcConfirmation.qcReviewer ?? null,
          verifiedAt: slip.qcConfirmation.verifiedAt ?? null,
          internalRemarks: slip.qcConfirmation.remarks ?? null,
        }
      : undefined,
    sectionVisibility: options.sectionVisibility,
    checklistItemsBn: options.checklistItemsBn.length ? options.checklistItemsBn : slip.checklistItemsBn,
    ...(a
      ? {
          accountingSummary: {
            grossMerchandiseSubtotalPoisha: a.grossMerchandiseSubtotalPoisha,
            promoDiscountPoisha: a.promoDiscountPoisha,
            netMerchandiseSalesPoisha: a.netMerchandiseSalesPoisha,
            productDiscountPoisha: a.productDiscountPoisha,
            couponDiscountPoisha: a.couponDiscountPoisha,
            additionalChargePoisha: a.additionalChargePoisha,
            customerDeliveryChargePoisha: a.customerDeliveryChargePoisha,
            estimatedActualCourierCostPoisha: a.estimatedActualCourierCostPoisha,
            actualCourierCostPoisha: a.actualCourierCostPoisha,
            deliverySubsidyPoisha: a.deliverySubsidyPoisha,
            packagingMaterialCostPoisha: a.packagingMaterialCostPoisha,
            totalCustomerPayablePoisha: a.totalCustomerPayablePoisha,
            advancePaidPoisha: a.advancePaidPoisha,
            codCollectablePoisha: a.codCollectablePoisha,
            totalSupplierCostPoisha: a.totalSupplierCostPoisha,
            totalSupplierProfitPoisha: a.totalSupplierProfitPoisha,
            totalSupplierPayableEscrowPoisha: a.totalSupplierPayableEscrowPoisha,
            grossPlatformMarginPoisha: a.grossPlatformMarginPoisha,
            estimatedVatOnMarginPoisha: a.estimatedVatOnMarginPoisha,
            netPlatformRetainedProfitPoisha: a.netPlatformRetainedProfitPoisha,
            actualNetProfitPoisha: a.actualNetProfitPoisha,
            vendorSplitBreakdown: a.vendorSplitBreakdown,
          },
        }
      : {}),
    lines,
    branding: { brandNameBn: options.brandNameBn ?? '' },
  };
}
