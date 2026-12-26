import { parseTakaStringToPoisha } from '@/src/lib/money';
import { aboutPageCmsPayloadSchema, getStorefrontConfig, storefrontContentSchema, safeStoreUrl } from '@/src/lib/storefront/storefront-config';
import { updateAboutPageCms, updateStorefrontContent } from '@/src/lib/admin/storefront-settings-service';
import {
  getNotificationEmailSettings,
  getRecentNotificationEmailLogs,
  sendTestAdminEmail,
  updateNotificationEmailSettings,
} from '@/src/lib/notifications/admin-email';
import { backendRoute } from '@/src/lib/db/backend-route';
// app/api/admin/workspace/route.ts
// Server-Side Admin ERP Workspace API (Phase 4A + Phase 4B + Phase 4C):
//   - GET: Role-filtered, field-sanitized workspace snapshot + Phase 4B Print/Courier360/VendorEscrow + Phase 4C Finance/Product360/Automation/ControlCenter
//   - POST: Phase 4A + Phase 4B + Phase 4C operations

import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { canExecuteWorkspaceAction } from '@/src/lib/security/workspace-policy';
import { cryptoRandomInt } from '@/src/lib/security/secure-id';
import { z } from 'zod';
import { SALES_UNITS } from '@/src/lib/storefront/sales-unit';
import { dayKeyDhaka } from '@/src/lib/analytics/analytics-maintenance';
import {
  adminResetUserSecurity,
  appendImmutableAuditLog,
  autoSyncOrdersCourierGeo,
  createAdminUserBySuperAdmin,
  createSmartAdminOrder,
  executeOrderGridAction,
  getActorSecurityContext,
  getAdminWorkspaceSnapshot,
  lookupCustomerHistoryByPhone,
  readAdminStore,
  updateAdminUserBySuperAdmin,
  updateFullOrderDetails,
  updateOrderCourierMeta,
  upsertCustomRolePermissionMatrix,
  verifyAdvancePayment,
  writeAdminStore,
} from '@/src/lib/admin/phase4a-service';
import {
  adminDirectVendorSettlement,
  auditAndCloseVendorContract,
  computeCourier360Summary,
  computeManualCourierAccountsSummary,
  confirmBatchHandoverShipped,
  createPickupBatchAndManifest,
  generateOrderPrintSlips,
  getAllDistrictDeliveryRatesWithOverrides,
  getVendorEscrowOverviewForActor,
  processFourWayOrderReturn,
  readPhase4BStore,
  recordCourierRemittanceSettlement,
  recordManualCourierRemittance,
  recordManualVendorLedgerEntry,
  requestVendorPayout,
  resolveVendorPayoutRequest,
  syncAllCourierTrackingStatuses,
  updatePrintTemplateConfig,
  readOrderPackaging,
  updateOrderPackaging,
  readPrintDesignSettings,
  updatePrintDesignSettings,
  listCourierConfigs,
  getCourierConfig,
  bulkUpsertDistrictDeliveryRates,
  upsertCourierClaim,
  upsertCourierConfig,
  upsertDistrictDeliveryRateOverride,
  upsertManualCourierParcel,
} from '@/src/lib/admin/phase4b-service';
import {
  autoBookOrderWithCourier,
  getCourierProviderBySlugInternal,
  getDefaultCourierProviderInternal,
  listCourierProvidersPublic,
  toCourierProviderPublicDTO,
} from '@/src/lib/courier/courier-registry-service';
import {
  addExpenseOrAdSpendEntry,
  computeFinancialMoneyMapAndPnl,
  computeProduct360List,
  computeStockIntakeVariants,
  executeAutomationRuleSimulation,
  executeGoogleSheetsOneWaySync,
  getMaskedCredentialsList,
  readPhase4CStore,
  receiveConsignmentStockWithQc,
  renderOrderMessagePreview,
  runScheduledJobNow,
  saveOrRevokeEncryptedCredential,
  toggleAutomationRuleOrKillSwitch,
  updateMessageTemplateAndTrigger,
  updateSiteBrandingAndThresholds,
  upsertCustomerBlacklist,
  upsertPromoCodeRule,
  writePhase4CStore,
  type MessageDispatchLogRecord,
} from '@/src/lib/admin/phase4c-service';
import {
  runConsignmentLifecycleDryRun,
  runPhase5PreLaunchAudit,
  simulateRoleFieldSanitization,
} from '@/src/lib/admin/phase5-service';
import {
  generateCourierBulkExport,
  generateSystemBackupSnapshot,
  getModeratedReviewsList,
  getPhase6WorkspaceOverview,
  moderateProductReview,
  parseAndReconcileCourierRemittanceCsv,
  processCourierWebhookPayload,
  recordAbandonedCartReminderSent,
  recoverAbandonedCartToOrder,
} from '@/src/lib/admin/phase6-service';
import {
  autoPromoteEligibleEscrowSafe,
  createLedgerReversalRequest,
  createMarginSafeFlashCampaign,
  executeCustomerRefundWorkflow,
  getLockedEscrowDiagnostics,
  getPhase7WorkspaceOverview,
  promoteMaturedEscrowEntriesBatch,
  recordAdminConsignmentIntake,
  resolveCustomerRefundRequest,
  resolveLedgerReversalRequest,
  resolveVendorPriceProposal,
  reviewConsignmentDispatchLot,
  splitOrderIntoVendorFulfillmentGroups,
  submitConsignmentDispatchLot,
  submitVendorPriceProposal,
  upsertSupplierProductOffer,
} from '@/src/lib/admin/phase7-service';
import {
  deleteAdminProduct,
  findDuplicateBkashTrxId,
  setAdminProductStatus,
  readErpState,
  submitManualBkashPayment,
  updateAboutContactPageSettings,
  updateCustomerInquiryStatus,
  upsertAdminCategory,
  upsertAdminProduct,
  sanitizeSiteSettingsForPublic,
} from '@/src/lib/db/repository';
import { reviewManualBkashSubmission } from '@/src/lib/finance/manual-bkash-review';
import {
  ADMIN_SESSION_COOKIE_NAME,
  assertJsonBodySize,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
  verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import { createOrderInputSchema, normalizeBdPhone, normalizeDigits } from '@/src/lib/validators';
import {
  canAccessAdminWorkspace,
  hasModulePermission,
  type PermissionModuleKey,
  type SystemRoleSlug,
} from '@/src/types/permissions';
import { listVendorRequests } from '@/src/lib/vendor/vendor-request-store';
import { listKycRecords } from '@/src/lib/vendor/vendor-kyc';
import {
  adminDeleteCustomerAddressWithAudit,
  adminDisableCustomerMfaWithAudit,
  adminModerateCustomerReview,
  adminPromoteGuestToCustomerWithAudit,
  adminRequestCustomerPhoneEditOtp,
  adminResetCustomerPasswordWithAudit,
  adminSetCustomerStatusWithAudit,
  adminSetOrderReturnWindowOverride,
  adminSettleOrderReturnRefund,
  adminUpdateCustomerIdentityWithOtp,
  adminUpdateReturnWindowHours,
  adminUpsertCustomerAddressWithAudit,
  adminUpsertGuestCustomerProfileWithAudit,
  listAdminCustomerAccounts,
  listAdminGuestCustomerProfiles,
} from '@/src/lib/admin/customer-admin-service';

async function handleGET(req: NextRequest) {
  // CRITICAL SECURITY FIX (Phase 1): NEVER default to 'usr-super-admin' when token is missing or invalid!
  const rawToken =
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
    extractAdminSessionTokenFromRequest(req);
  const session = verifyAdminSessionToken(rawToken);
  if (!session || session.purpose === 'enrollment') {
    return NextResponse.json(
      {
        authorized: false,
        requiresFirstLoginGate: false,
        errorBn: 'অনুগ্রহ করে অ্যাডমিন প্যানেলে লগইন করুন (401 Unauthorized)।',
        errorEn: 'Please log in to the admin panel (401 Unauthorized).',
      },
      { status: 401 }
    );
  }

  const userId = session.userId;
  const actor = getActorSecurityContext(userId);
  if (!actor || session.roleSlug !== actor.roleSlug || !canAccessAdminWorkspace(actor)) {
    return NextResponse.json({ authorized: false, errorBn: 'অ্যাডমিন ওয়ার্কস্পেসে প্রবেশের অনুমতি নেই।', errorEn: 'You do not have permission to access the admin workspace.' }, { status: 403 });
  }
  const snapshot = getAdminWorkspaceSnapshot(userId);
  if (!snapshot.authorized || !snapshot.currentUser) {
    return NextResponse.json(snapshot, { status: 401 });
  }

  const ctx = getActorSecurityContext(userId);
  const p4b = readPhase4BStore();
  const p4c = readPhase4CStore();
  const adminStore = readAdminStore();
  const erpState = readErpState();
  const isSuperAdmin = snapshot.currentUser.roleSlug === 'super_admin';
  const canReadMarketingFinance = snapshot.currentUser.roleSlug === 'marketing_manager' &&
    hasModulePermission(ctx, 'expenses', 'read');

  return NextResponse.json({
    ...snapshot,
    csrfToken: session.csrfToken,
    // Amounts are claims until approved; keep this sensitive ledger view super-admin only.
    manualPaymentSubmissions: isSuperAdmin
      ? (erpState.manualBkashSubmissions ?? []).map(
          ({
            submissionId,
            orderNo,
            trxId,
            provider,
            senderPhone,
            senderPhoneMasked,
            senderPhoneMatchesOrderPhone,
            submittedAmountPoisha,
            expectedPayablePoisha,
            status,
            submittedByRole,
            submittedByUsername,
            submittedAt,
            reviewedByUsername,
            reviewedAt,
            reviewNoteBn,
          }) => ({
            submissionId,
            orderNo,
            trxId,
            provider: provider ?? 'bkash',
            senderPhone,
            senderPhoneMasked,
            senderPhoneMatchesOrderPhone,
            submittedAmountPoisha,
            expectedPayablePoisha,
            status,
            submittedByRole,
            submittedByUsername,
            submittedAt,
            reviewedByUsername,
            reviewedAt,
            reviewNoteBn,
          })
        )
      : [],
    emergencyStopActive: isSuperAdmin ? p4c.emergencyStopActive === true : undefined,
    siteSettings: isSuperAdmin ? erpState.siteSettings : sanitizeSiteSettingsForPublic(erpState.siteSettings),
    printConfig: p4b.printConfig,
    // Two-page PDF design + courier configuration: super admin only.
    printConfigV2: isSuperAdmin ? readPrintDesignSettings() : undefined,
    courierConfigs: isSuperAdmin ? listCourierConfigs() : [],
    courierHubProviders: listCourierProvidersPublic(),
    // Company-wide courier and finance records remain Super Admin only.
    orderPackagingRecords: ctx && hasModulePermission(ctx, 'packaging', 'read') ? (p4b.orderPackagingRecords ?? []) : [],
    districtRates: isSuperAdmin ? getAllDistrictDeliveryRatesWithOverrides() : [],
    courier360: isSuperAdmin ? computeCourier360Summary() : [],
    manualCourierParcels: isSuperAdmin ? (p4b.manualCourierParcels ?? []) : [],
    courierAccountsSummary: isSuperAdmin ? computeManualCourierAccountsSummary() : null,
    pickupBatches: isSuperAdmin ? p4b.pickupBatches : [],
    remittanceLedger: isSuperAdmin ? p4b.courierRemittanceLedger : [],
    courierClaims: isSuperAdmin ? p4b.courierClaims : [],
    vendorEscrow: ctx && isSuperAdmin
      ? {
          ...getVendorEscrowOverviewForActor(ctx),
          lockedEscrowDiagnostics: getLockedEscrowDiagnostics(),
        }
      : {
          vendors: [],
          ledgerEntries: [],
          payoutRequests: [],
          returnResolutions: [],
          lockedEscrowDiagnostics: null,
        },
    // Phase 4C Data
    product360: ctx && isSuperAdmin ? computeProduct360List(ctx) : [],
    // Minimal variant picker for the stock receiving forms. Available to every
    // non-vendor role so packaging/ops staff can receive stock without the
    // super-admin-only Product 360 aggregate.
    stockIntakeVariants: ctx ? computeStockIntakeVariants(ctx) : [],
    moneyMapPnl:
      ctx && (isSuperAdmin || canReadMarketingFinance) ? computeFinancialMoneyMapAndPnl(ctx) : null,
    expenses: isSuperAdmin ? p4c.expenses : canReadMarketingFinance
      ? p4c.expenses.filter((e) => e.category === 'ad_spend') : [],
    promoCodes: isSuperAdmin ? erpState.promoCodes : [],
    blacklistedPhones: isSuperAdmin ? adminStore.blacklistedPhones : {},
    messageTemplates: isSuperAdmin ? p4c.messageTemplates : [],
    messageLogs: isSuperAdmin ? p4c.messageLogs : [],
    automationKillSwitchActive: p4c.automationKillSwitchActive,
    automationRules: isSuperAdmin ? p4c.automationRules : [],
    automationLogs: isSuperAdmin ? p4c.automationLogs : [],
    sheetsSyncHistory: isSuperAdmin ? p4c.sheetsSyncHistory : [],
    maskedCredentials: isSuperAdmin ? getMaskedCredentialsList() : [],
    notificationEmailSettings: isSuperAdmin ? getNotificationEmailSettings() : null,
    notificationEmailLogs: isSuperAdmin ? getRecentNotificationEmailLogs(60) : [],
    scheduledJobs: isSuperAdmin ? p4c.scheduledJobs : [],
    // Phase 5 Pre-Launch Audit & Verification Center
    phase5Audit: null,
    phase5RoleInspection: isSuperAdmin
      ? simulateRoleFieldSanitization('public_customer')
      : null,
    phase5LifecycleDryRun: null,
    // Phase 6 Live Ops, Cart Recovery CRM, Courier Webhooks & Backup Snapshot
    phase6Overview: ctx && isSuperAdmin ? getPhase6WorkspaceOverview(ctx) : null,
    // Phase 7 Self-Service Vendor Portal, Flash Campaigns & Executive Accounting
    phase7Overview: ctx && isSuperAdmin ? getPhase7WorkspaceOverview(ctx) : null,
    // Product Studio and Catalog Management
    canModerateProductReviews: canExecuteWorkspaceAction(ctx, 'moderate_product_review'),
    // Staff moderation must not unlock the broader Phase 6 CRM and reporting payload.
    moderatedReviews: !isSuperAdmin && canExecuteWorkspaceAction(ctx, 'moderate_product_review')
      ? getModeratedReviewsList()
      : undefined,
    categories: erpState.categories,
    vendors: isSuperAdmin ? p4b.vendors : [],
    vendorSupportTickets: isSuperAdmin
      ? (p4b.supportTickets ?? [])
          .filter((ticket) => ticket.status === 'open')
          .map((ticket) => {
            const vendor = p4b.vendors.find((v) => v.vendorId === ticket.vendorId);
            const lastMsg = ticket.messages[ticket.messages.length - 1];
            return {
              ticketId: ticket.ticketId,
              vendorId: ticket.vendorId,
              vendorCode: vendor?.vendorCode ?? ticket.vendorId,
              vendorNameBn: vendor?.businessNameBn ?? 'ভেন্ডর',
              subject: ticket.subject,
              status: ticket.status,
              lastSender: lastMsg?.sender ?? 'vendor',
              messageCount: ticket.messages.length,
              updatedAt: ticket.updatedAt,
            };
          })
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      : [],
    pendingVendorRequests: isSuperAdmin
      ? listVendorRequests()
          .filter((request) => request.status === 'pending_review')
          .map((request) => {
            const vendor = p4b.vendors.find((v) => v.vendorId === request.vendorId);
            return {
              requestId: request.requestId,
              vendorId: request.vendorId,
              vendorCode: vendor?.vendorCode ?? request.vendorId,
              vendorNameBn: vendor?.businessNameBn ?? 'ভেন্ডর',
              kind: request.kind,
              createdAt: request.createdAt,
            };
          })
      : [],
    pendingVendorKycDocs:
      ctx && isSuperAdmin
        ? listKycRecords(ctx)
            .filter((doc) => doc.status === 'pending_review')
            .map((doc) => {
              const vendorId = 'vendorId' in doc ? String(doc.vendorId) : '';
              const vendor = p4b.vendors.find((v) => v.vendorId === vendorId);
              return {
                documentId: doc.documentId,
                vendorId,
                vendorCode: vendor?.vendorCode ?? vendorId,
                vendorNameBn: vendor?.businessNameBn ?? 'ভেন্ডর',
                category: doc.category,
                createdAt: doc.createdAt,
              };
            })
        : [],
    // Customer Inquiries & About/Contact Page Content
    inquiries: isSuperAdmin ? erpState.inquiries ?? [] : [],
    aboutContactPage: erpState.siteSettings.aboutContactPage,
    // Customer Governance & Return Window Policy
    customerAccounts: listAdminCustomerAccounts(ctx),
    guestCustomerProfiles: listAdminGuestCustomerProfiles(ctx),
    returnWindowHours: erpState.siteSettings.returnWindowHours ?? 24,
  });
}

const workspacePostSchema = z.discriminatedUnion('operation', [
  // Phase 4A Operations
  z.object({
    operation: z.literal('lookup_phone'),
    phone: z.string(),
  }),
  z.object({
    operation: z.literal('create_smart_order'),
    orderInput: createOrderInputSchema,
    duplicateOverrideReason: z.string().optional(),
    customDiscountPoisha: z.number().int().min(0).optional(),
  }),
  z.object({
    operation: z.literal('order_grid_action'),
    orderNos: z.array(z.string().min(1)).min(1).max(200),
    actionType: z.enum([
      'update_status',
      'fix_address',
      'verify_bkash',
      'book_courier',
      'log_call_attempt',
      'log_call_status',
      'add_staff_note',
      'attach_tracking',
    ]),
    trackingCode: z.string().trim().min(1).max(120).optional(),
    consignmentId: z.string().trim().max(120).optional(),
    customCourierName: z.string().trim().max(120).nullable().optional(),
    customTrackingUrl: z
      .string()
      .trim()
      .max(600)
      .refine(
        (v) => {
          if (!v) return true;
          try {
            const u = new URL(v);
            return u.protocol === 'https:' || u.protocol === 'http:';
          } catch {
            return false;
          }
        },
        'ট্র্যাকিং লিংক অবশ্যই সঠিক http:// বা https:// URL হতে হবে।'
      )
      .nullable()
      .optional(),
    advanceToStatus: z.enum(['shipped', 'out_for_delivery']).optional(),
    newStatus: z
      .enum([
        'pending_confirmation',
        'confirmed',
        'packed',
        'shipped',
        'out_for_delivery',
        'delivered',
        'partial_delivered',
        'return_initiated',
        'returned',
        'cancelled',
      ])
      .optional(),
    courierProvider: z
      .enum(['pathao', 'steadfast', 'redx', 'carrybee', 'paperfly', 'ecourier', 'bd_post', 'manual'])
      .optional(),
    courierSlug: z.string().trim().max(49).optional(),
    callStatus: z
      .enum([
        'pending',
        'confirmed_yes',
        'not_answered_busy',
        'cancelled_no',
        'call_back_requested',
      ])
      .optional(),
    callStatusNote: z.string().optional(),
    streetAddress: z.string().optional(),
    landmark: z.string().optional(),
    addressOverrideReason: z.string().optional(),
    staffNote: z.string().optional(),
    // Verifying a TrxID you entered yourself trips maker-checker; a super admin
    // may override only with an explicit reason, which is audited.
    selfApprovalOverrideReasonBn: z.string().optional(),
  }),
  z.object({
    operation: z.literal('update_full_order'),
    orderNo: z.string().min(1),
    customerName: z.string().trim().min(2),
    customerPhone: z.string().trim().min(11),
    divisionId: z.number().int().min(1).max(8).optional(),
    districtId: z.number().int().min(1).max(64),
    upazilaId: z.number().int().min(1),
    streetAddress: z.string().trim().min(2),
    landmark: z.string().trim().optional().default(''),
    postCode: z
      .string()
      .trim()
      .max(10)
      .transform((val) => {
        const clean = normalizeDigits(val).replace(/\D/g, '').slice(0, 4);
        return clean || undefined;
      })
      .optional(),
    postOffice: z.string().trim().max(120).optional(),
    recipientCity: z.string().trim().max(80).optional(),
    recipientZone: z.string().trim().max(120).optional(),
    recipientArea: z.string().trim().max(300).optional(),
    pathaoItemType: z.enum(['parcel', 'document', 'fragile']).optional(),
    pathaoStoreName: z.string().trim().max(100).optional(),
    totalWeightGrams: z.number().int().min(50).max(50000).optional(),
    specialInstruction: z.string().trim().max(500).optional(),
    bdPostServiceType: z
      .preprocess((val) => {
        if (typeof val !== 'string') return val;
        const norm = val.trim().toLowerCase();
        if (norm === 'vpp_cod' || norm === 'vpp_parcel') return 'VPP_PARCEL';
        if (norm === 'gep') return 'GEP';
        if (norm === 'ems' || norm === 'ems_dak') return 'EMS_DAK';
        if (norm === 'registered_parcel') return 'REGISTERED_PARCEL';
        return val.trim().toUpperCase();
      }, z.enum(['GEP', 'VPP_PARCEL', 'REGISTERED_PARCEL', 'EMS_DAK']))
      .optional(),
    bdPostDeclaredValuePoisha: z.number().int().min(0).optional(),
    items: z
      .array(
        z.object({
          productId: z.string().optional(),
          variantId: z.string().min(1),
          quantity: z.number().int().min(1),
          unitSalePricePoisha: z.number().int().min(0).optional(),
        })
      )
      .optional(),
    discountPoisha: z.number().int().min(0),
    deliveryChargePoisha: z.number().int().min(0),
    advancePaidPoisha: z.number().int().min(0),
    paymentMethod: z.enum([
      'cod',
      'bkash_manual',
    ]),
    paymentStatus: z.enum([
      'unpaid',
      'partial_verified',
      'paid_verified',
      'remitted',
      'refunded',
    ]),
    manualPaymentTrxId: z.string().nullable().optional(),
    courierProvider: z.enum([
      'manual',
      'steadfast',
      'pathao',
      'redx',
      'carrybee',
      'paperfly',
      'ecourier',
      'bd_post',
    ]),
    customCourierName: z.string().trim().max(120).nullable().optional(),
    customTrackingUrl: z
      .string()
      .trim()
      .max(600)
      .refine(
        (v) => {
          if (!v) return true;
          try {
            const u = new URL(v);
            return u.protocol === 'https:' || u.protocol === 'http:';
          } catch {
            return false;
          }
        },
        'ট্র্যাকিং লিংক অবশ্যই সঠিক http:// বা https:// URL হতে হবে।'
      )
      .nullable()
      .optional(),
    consignmentId: z.string().nullable().optional(),
    trackingCode: z.string().nullable().optional(),
    status: z.enum([
      'pending_confirmation',
      'confirmed',
      'packed',
      'shipped',
      'out_for_delivery',
      'delivered',
      'return_initiated',
      'returned',
      'cancelled',
    ]),
    source: z.enum([
      'storefront',
      'facebook',
      'whatsapp',
      'instagram',
      'phone_call',
      'other',
    ]),
    callStatus: z
      .enum([
        'pending',
        'confirmed_yes',
        'not_answered_busy',
        'cancelled_no',
        'call_back_requested',
      ])
      .optional(),
    callStatusNote: z.string().optional(),
    internalStaffNote: z.string().optional(),
    addressOverrideReason: z.string().optional(),
  }),
  z.object({
    operation: z.literal('record_dispatched_message'),
    orderNo: z.string().min(1),
    eventKey: z.enum([
      'ORDER_CONFIRMED',
      'ADVANCE_REMINDER',
      'ORDER_PACKED',
      'ORDER_SHIPPED',
      'OUT_FOR_DELIVERY',
      'ORDER_DELIVERED',
      'DELIVERY_DELAYED',
      'RETURN_INITIATED',
      'PAYOUT_APPROVED_PAID',
    ]),
    channel: z.enum(['wa_me', 'sms_app', 'copy_clipboard']),
    recipientPhone: z.string().min(10).max(24),
    messageText: z.string().min(1).max(2000),
  }),
  z.object({
    operation: z.literal('create_user'),
    username: z.string().trim().min(3),
    email: z
      .string({ error: 'ইমেইল ঠিকানা আবশ্যক — পাসওয়ার্ড রিসেট লিংক এই ঠিকানাতেই যাবে।' })
      .trim()
      .email({ error: 'বৈধ ইমেইল ঠিকানা দিন (উদাহরণ: staff@example.com)।' })
      .max(254),
    phone: z.string().trim().max(20).nullable().optional(),
    displayNameBn: z.string().trim().min(2),
    displayNameEn: z.string().trim().optional().default(''),
    roleSlug: z.enum([
      'super_admin',
      'admin',
      'customer_support',
      'order_manager',
      'finance_manager',
      'vendor',
      'marketing_manager',
      'packaging_manager',
    ]),
    vendorId: z.string().nullable().optional(),
    maxDiscountBp: z.number().int().min(0).max(5000).optional(),
    initialPassword: z.string().max(128).optional(),
    mustChangePassword: z.boolean().optional(),
    require2fa: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('update_user_profile'),
    targetUserId: z.string().min(1),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{3,40}$/, { error: 'ইউজারনেম ৩-৪০ অক্ষরের হতে হবে (a-z, 0-9, _)।' })
      .optional(),
    email: z.string().trim().email({ error: 'বৈধ ইমেইল ঠিকানা দিন।' }).max(254).optional(),
    phone: z.string().trim().max(20).nullable().optional(),
    displayNameBn: z.string().trim().min(2).max(120).optional(),
    displayNameEn: z.string().trim().max(120).optional(),
    roleSlug: z
      .enum([
        'super_admin',
        'admin',
        'customer_support',
        'order_manager',
        'finance_manager',
        'vendor',
        'marketing_manager',
        'packaging_manager',
      ])
      .optional(),
    vendorId: z.string().nullable().optional(),
    maxDiscountBp: z.number().int().min(0).max(5000).optional(),
    maskCustomerPiiForVendor: z.boolean().optional(),
    require2fa: z.boolean().optional(),
    isActive: z.boolean().optional(),
    unlockAccount: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('reset_user_security'),
    targetUserId: z.string().min(1),
    action: z.enum([
      'reset_password',
      'set_password',
      'reset_2fa',
      'toggle_active',
      'unlock_account',
    ]),
    adminTotpCode: z.string().trim().max(16).optional().default(''),
    newPassword: z.string().max(128).optional(),
    mustChangePassword: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('upsert_role_matrix'),
    roleSlug: z.enum([
      'super_admin',
      'admin',
      'customer_support',
      'order_manager',
      'finance_manager',
      'vendor',
      'marketing_manager',
      'packaging_manager',
    ]),
    nameBn: z.string().trim().min(2),
    nameEn: z.string().trim().optional().default(''),
    maxDiscountBp: z.number().int().min(0).max(5000),
    maskCustomerPiiForVendor: z.boolean(),
    require2fa: z.boolean().optional(),
    moduleUpdates: z
      .array(
        z.object({
          moduleKey: z.string(),
          canRead: z.boolean(),
          canCreate: z.boolean(),
          canUpdate: z.boolean(),
          canDelete: z.boolean(),
        })
      )
      .optional(),
  }),
  // Phase 4B Operations
  z.object({
    operation: z.literal('generate_print_slips'),
    recordPrint: z.boolean().optional(),
    orderNos: z.array(z.string().trim().min(1).max(64)).min(1).max(100),
    sortBy: z
      .enum(['order_no', 'vendor', 'courier', 'district', 'sku'])
      .optional(),
  }).strict(),
  z.object({
    operation: z.literal('update_print_config'),
    patch: z.object({
      defaultMode: z.literal('a4_3part').optional(),
      part1TitleBn: z.string().trim().min(2).max(100).optional(),
      part1TitleEn: z.string().trim().min(2).max(100).optional(),
      part2TitleBn: z.string().trim().min(2).max(100).optional(),
      part2TitleEn: z.string().trim().min(2).max(100).optional(),
      part3TitleBn: z.string().trim().min(2).max(100).optional(),
      part3TitleEn: z.string().trim().min(2).max(100).optional(),
      part1HeightMm: z.number().int().min(60).max(120).optional(),
      part2HeightMm: z.number().int().min(60).max(120).optional(),
      part3HeightMm: z.number().int().min(60).max(120).optional(),
      checklistItemsBn: z.array(z.string().trim().max(160)).max(20).optional(),
      footerNoteBn: z.string().trim().max(300).optional(),
      autoSyncSiteSettings: z.boolean().optional(),
      overrideSupportPhone: z.string().trim().max(40).optional(),
      overrideSenderNameBn: z.string().trim().max(100).optional(),
      overrideSenderAddressBn: z.string().trim().max(240).optional(),
      returnPolicyBn: z.string().trim().max(400).optional(),
      supportInfoBn: z.string().trim().max(300).optional(),
      defaultParcelTypeBn: z.string().trim().max(80).optional(),
      showCourierDeliveryCharge: z.boolean().optional(),
      showPart1PaymentRef: z.boolean().optional(),
      showPart1Policies: z.boolean().optional(),
      showPart2ParcelType: z.boolean().optional(),
      showPart3PaymentSubmissions: z.boolean().optional(),
      showPart3ProfitFormula: z.boolean().optional(),
      showPart3QcChecklist: z.boolean().optional(),
      showPart3Confirmation: z.boolean().optional(),
    }).strict(),
  }).strict(),
  z.object({
    operation: z.literal('update_print_design'),
    patch: z.object({
      accentHex: z.string().trim().max(9).optional(),
      logoPosition: z.enum(['left', 'center', 'right', 'hidden']).optional(),
      fontScale: z.number().min(0.85).max(1.15).optional(),
      boldHeadings: z.boolean().optional(),
      showBusinessHeader: z.boolean().optional(),
      showNotes: z.boolean().optional(),
      showPackaging: z.boolean().optional(),
      fields: z.record(z.string().max(40), z.boolean()).optional(),
      labels: z.record(z.string().max(40), z.string().trim().max(60)).optional(),
      customFields: z
        .array(
          z
            .object({
              key: z.string().trim().regex(/^[a-z0-9_]{1,24}$/),
              label: z.string().trim().min(1).max(40),
              value: z.string().trim().min(1).max(120),
              showOnPage1: z.boolean().optional(),
              showOnPage2: z.boolean().optional(),
            })
            .strict(),
        )
        .max(5)
        .optional(),
      table: z
        .object({
          borderWidthPt: z.number().min(0).max(1.5).optional(),
          borderHex: z.string().trim().max(9).optional(),
          rowPaddingPt: z.number().min(3).max(10).optional(),
        })
        .strict()
        .optional(),
      sectionGapPt: z.number().min(8).max(20).optional(),
      vatOnMarginBps: z.number().min(0).max(2500).optional(),
    }).strict(),
  }).strict(),
  z.object({
    operation: z.literal('upsert_courier_config'),
    provider: z.enum(['manual', 'steadfast', 'pathao', 'redx', 'bd_post']),
    patch: z.object({
      labelBn: z.string().trim().min(1).max(60).optional(),
      labelEn: z.string().trim().min(1).max(60).optional(),
      trackingUrlTemplate: z.string().trim().max(300).optional(),
      logoDataUrl: z.string().max(90_000).optional(),
      apiMode: z.enum(['none', 'manual', 'rest', 'webhook']).optional(),
      credentialKeyNames: z.array(z.string().trim().max(60)).max(20).optional(),
      serviceTypesBn: z.array(z.string().trim().max(60)).max(20).optional(),
      requiredFieldsBn: z.array(z.string().trim().max(60)).max(20).optional(),
      optionalFieldsBn: z.array(z.string().trim().max(60)).max(20).optional(),
      isActive: z.boolean().optional(),
    }).strict(),
  }).strict(),
  z.object({
    operation: z.literal('update_order_packaging'),
    orderNo: z.string().trim().min(1).max(64),
    patch: z.object({
      status: z.enum(['pending', 'processing', 'packed', 'ready_for_dispatch', 'shipped']).optional(),
      productCollected: z.boolean().optional(),
      quantityVerified: z.boolean().optional(),
      variantVerified: z.boolean().optional(),
      qualityChecked: z.boolean().optional(),
      accessoriesIncluded: z.boolean().optional(),
      customerNotesChecked: z.boolean().optional(),
      invoiceIncluded: z.boolean().optional(),
      packagingCompleted: z.boolean().optional(),
      finalInspection: z.boolean().optional(),
      packingOfficerUsername: z.string().trim().max(60).nullable().optional(),
      qcReviewerUsername: z.string().trim().max(60).nullable().optional(),
      financialReviewerUsername: z.string().trim().max(60).nullable().optional(),
      noteBn: z.string().trim().max(500).optional(),
    }).strict(),
  }).strict(),
  z.object({
    operation: z.literal('upsert_district_rate'),
    districtId: z.number().int().min(1).max(64),
    base1KgPoisha: z.number().int().min(0),
    extraPerKgPoisha: z.number().int().min(0),
    bdPostPerKgPoisha: z.number().int().min(0),
    isFreeDeliveryDistrict: z.boolean(),
  }),
  z.object({
    operation: z.literal('bulk_upsert_district_rates'),
    districtIds: z.array(z.number().int().min(1).max(64)).min(1).max(64),
    resetToDefaults: z.boolean().optional(),
    base1KgPoisha: z.number().int().min(0).optional(),
    extraPerKgPoisha: z.number().int().min(0).optional(),
    bdPostPerKgPoisha: z.number().int().min(0).optional(),
    isFreeDeliveryDistrict: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('create_pickup_batch'),
    courierProvider: z.enum([
      'pathao',
      'steadfast',
      'bd_post',
      'manual',
    ]),
    orderNos: z.array(z.string().min(1)).optional(),
  }),
  z.object({
    operation: z.literal('confirm_batch_handover'),
    batchId: z.string().min(1),
    riderName: z.string().min(2),
    riderPhone: z.string().min(5),
  }),
  z.object({
    operation: z.literal('settle_courier_remittance'),
    settlementRef: z.string().min(2),
    courierProvider: z.enum([
      'pathao',
      'steadfast',
      'bd_post',
      'manual',
    ]),
    items: z
      .array(
        z.object({
          orderNo: z.string().min(1),
          courierFeeDeductedPoisha: z.number().int().min(0),
          remittedAmountPoisha: z.number().int().min(0),
        })
      )
      .min(1),
  }),
  z.object({
    operation: z.literal('process_four_way_return'),
    orderNo: z.string().min(1),
    faultType: z.enum([
      'WAREHOUSE_PACKAGING_FAULT',
      'SUPPLIER_DEFECT',
      'CUSTOMER_INTACT_RETURN',
      'COURIER_NEGLIGENCE',
    ]),
    proofUrl: z.string().default(''),
    noteBn: z.string().min(2),
    wasAlreadyPaidOut: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('request_vendor_payout'),
    vendorId: z.string().min(1),
    requestedAmountPoisha: z.number().int().min(100),
    payoutMethodBn: z.string().optional(),
    payoutAccountNo: z.string().optional(),
  }),
  z.object({
    operation: z.literal('resolve_vendor_payout'),
    payoutId: z.string().min(1),
    decision: z.enum(['approve', 'reject', 'mark_paid']),
    rejectionReasonBn: z.string().optional(),
    paymentTrxId: z.string().optional(),
    proofUrl: z.string().optional(),
    feePoisha: z.number().int().min(0).optional(),
    senderAccountNo: z.string().optional(),
    noteBn: z.string().optional(),
    paidAt: z.string().optional(),
  }),
  z.object({
    operation: z.literal('audit_vendor_closure'),
    vendorId: z.string().min(1),
  }),
  // Phase 4C Operations
  z.object({
    operation: z.literal('receive_qc_stock'),
    variantId: z.string().min(1),
    receivedQty: z.number().int().min(1),
    qcRejectedQty: z.number().int().min(0).optional(),
    qcProofUrl: z.string().min(4),
    noteBn: z.string().min(2),
  }),
  z.object({
    operation: z.literal('add_expense_or_ad'),
    category: z.enum([
      'ad_spend',
      'packaging',
      'courier_return_loss',
      'damage_compensation',
      'office_ops',
    ]),
    sourceChannel: z.enum([
      'facebook',
      'instagram',
      'whatsapp',
      'storefront',
      'general',
    ]),
    campaignName: z.string().trim().min(1).max(160),
    amountPoisha: z.number().int().min(100).max(Number.MAX_SAFE_INTEGER),
    expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    isRecurring: z.boolean().optional(),
    noteBn: z.string().trim().min(2).max(1000),
  }).strict(),
  z.object({
    operation: z.literal('upsert_promo_code'),
    code: z.string().trim().min(3).max(64),
    discountType: z.enum(['percentage_bp', 'fixed_poisha']),
    value: z.number().int().min(1),
    minOrderSubtotalPoisha: z.number().int().min(0),
    maxDiscountCapPoisha: z.number().int().min(1).nullable().optional(),
    isActive: z.boolean(),
    expiresAt: z.string().trim().min(4).max(64).nullable().optional(),
  }).strict(),
  z.object({
    operation: z.literal('upsert_blacklist'),
    phone: z.string().min(10),
    action: z.enum(['add', 'remove']),
    reasonBn: z.string().optional(),
  }),
  z.object({
    operation: z.literal('update_message_template'),
    eventKey: z.enum([
      'ORDER_CONFIRMED',
      'ADVANCE_REMINDER',
      'ORDER_PACKED',
      'ORDER_SHIPPED',
      'OUT_FOR_DELIVERY',
      'ORDER_DELIVERED',
      'DELIVERY_DELAYED',
      'RETURN_INITIATED',
      'PAYOUT_APPROVED_PAID',
    ]),
    templateBn: z.string().max(1200).optional(),
    templateEn: z.string().max(1200).optional(),
    waMeFreeEnabled: z.boolean().optional(),
    smsLinkFreeEnabled: z.boolean().optional(),
    whatsappCloudPaidEnabled: z.boolean().optional(),
    httpSmsGatewayEnabled: z.boolean().optional(),
    emailResendEnabled: z.boolean().optional(),
    delayMinutes: z.number().int().min(0).max(1440).optional(),
  }),
  z.object({
    operation: z.literal('preview_order_message'),
    orderNo: z.string().min(1),
    eventKey: z.enum([
      'ORDER_CONFIRMED',
      'ADVANCE_REMINDER',
      'ORDER_PACKED',
      'ORDER_SHIPPED',
      'OUT_FOR_DELIVERY',
      'ORDER_DELIVERED',
      'DELIVERY_DELAYED',
      'RETURN_INITIATED',
      'PAYOUT_APPROVED_PAID',
    ]),
  }),
  z.object({
    operation: z.literal('toggle_automation_rule'),
    globalKillSwitchActive: z.boolean().optional(),
    ruleId: z.string().optional(),
    isEnabled: z.boolean().optional(),
    dryRunOnly: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('simulate_automation_rule'),
    ruleId: z.string().min(1),
    sampleOrderNo: z.string().optional(),
  }),
  z.object({
    operation: z.literal('trigger_sheets_sync'),
    mode: z.enum(['incremental', 'full_resync']),
  }),
  z.object({
    operation: z.literal('save_or_revoke_credential'),
    keyName: z.enum([
      'RESEND_API_KEY',
      'BREVO_API_KEY',
      'WHATSAPP_CLOUD_TOKEN',
      'GOOGLE_SHEETS_WEBHOOK_URL',
    ]),
    action: z.enum(['save', 'revoke']),
    rawSecretValue: z.string().optional(),
  }),
  z.object({
    operation: z.literal('update_notification_email_settings'),
    enabled: z.boolean(),
    adminEmail: z.string().max(254),
    fromEmail: z.string().max(254),
    resendEnabled: z.boolean().optional(),
    brevoEnabled: z.boolean().optional(),
    primaryProvider: z.enum(['resend', 'brevo']).optional(),
    fallbackEnabled: z.boolean().optional(),
    events: z
      .object({
        ORDER_CONFIRMED: z.boolean().optional(),
        ORDER_PACKED: z.boolean().optional(),
        ORDER_SHIPPED: z.boolean().optional(),
        OUT_FOR_DELIVERY: z.boolean().optional(),
        ORDER_DELIVERED: z.boolean().optional(),
        RETURN_INITIATED: z.boolean().optional(),
        ORDER_CANCELLED: z.boolean().optional(),
        ABANDONED_CART: z.boolean().optional(),
      })
      .optional(),
  }),
  z.object({
    operation: z.literal('send_test_notification_email'),
    provider: z.enum(['auto', 'resend', 'brevo']).optional(),
  }),
  z.object({
    operation: z.literal('update_storefront_content'),
    content: storefrontContentSchema,
  }),
  z.object({
    operation: z.literal('update_about_page_cms'),
    content: aboutPageCmsPayloadSchema,
  }),
  z.object({
    operation: z.literal('update_branding_thresholds'),
    patch: z.object({
      brandNameBn: z.string().optional(),
      brandNameEn: z.string().optional(),
      taglineBn: z.string().optional(),
      supportPhone: z.string().optional(),
      whatsappNumber: z.string().optional(),
      bkashManualNumber: z.string().optional(),
      freeDeliveryThresholdPoisha: z.number().int().min(0).optional(),
      globalFreeDelivery: z.boolean().optional(),
      bdPostDefaultPerKgPoisha: z.number().int().min(0).optional(),
      mandatoryAdvanceThresholdPoisha: z.number().int().min(0).optional(),
      globalEscrowHoldDays: z.number().int().min(1).max(30).optional(),
      vatOnMarginBps: z.number().int().min(0).max(2500).optional(),
      minPayoutRequestPoisha: z.number().int().min(100).optional(),
      maintenanceMode: z.boolean().optional(),
      maintenanceMessageBn: z.string().optional(),
      pathaoDefaultStoreName: z.string().trim().max(100).optional(),
      pathaoDefaultItemType: z
        .enum(['parcel', 'document', 'fragile'])
        .optional(),
      courierSenderNameBn: z.string().trim().max(120).optional(),
      courierSenderPhone: z.string().trim().max(30).optional(),
      courierSenderAddressBn: z.string().trim().max(300).optional(),
      courierSenderPostCode: z.string().trim().max(10).optional(),
      defaultBdPostServiceType: z
        .enum(['GEP', 'VPP_PARCEL', 'REGISTERED_PARCEL', 'EMS_DAK'])
        .optional(),
    }),
  }),
  z.object({
    operation: z.literal('run_scheduled_job_now'),
    jobKey: z.enum([
      'escrow_maturity_promoter',
      'daily_sales_summary_push',
      'courier_status_poller',
      'sheets_one_way_mirror',
      'supabase_keep_alive_ping',
    ]),
  }),
  z.object({
    operation: z.literal('sync_courier_tracking'),
  }),
  // Phase 5 Operations
  z.object({
    operation: z.literal('run_phase5_audit'),
  }),
  z.object({
    operation: z.literal('inspect_role_sanitization'),
    roleSlug: z.enum([
      'public_customer',
      'vendor',
      'marketing_manager',
      'packaging_manager',
      'super_admin',
    ]),
  }),
  z.object({
    operation: z.literal('run_consignment_lifecycle_dry_run'),
    variantId: z.string().optional(),
    districtId: z.number().int().min(1).max(64).optional(),
    promoDiscountPoisha: z.number().int().min(0).optional(),
  }),
  // Phase 6 Operations
  z.object({
    operation: z.literal('recover_abandoned_cart'),
    cartId: z.string().min(1),
  }),
  z.object({
    operation: z.literal('record_cart_reminder'),
    cartId: z.string().min(1),
    channel: z.enum(['wa_me', 'sms_link']),
  }),
  z.object({
    operation: z.literal('simulate_courier_webhook'),
    provider: z.enum(['steadfast', 'pathao',  'bd_post', 'manual']),
    orderNo: z.string().min(1),
    rawStatus: z.enum([
      'delivered',
      'partial_delivered',
      'returned',
      'in_transit',
      'hold',
    ]),
  }),
  z.object({
    operation: z.literal('reconcile_courier_csv'),
    provider: z.enum(['steadfast', 'pathao',  'bd_post', 'manual']),
    settlementBatchRef: z.string().min(1),
    csvText: z.string().min(1),
  }),
  z.object({
    operation: z.literal('moderate_product_review'),
    reviewId: z.string().trim().min(1).max(100),
    decision: z.enum(['approved', 'rejected']),
  }).strict(),
  z.object({
    operation: z.literal('create_system_backup_snapshot'),
  }),
  // Phase 7 Operations
  z.object({
    operation: z.literal('submit_consignment_lot'),
    variantId: z.string().min(1),
    dispatchedQty: z.number().int().min(1),
    challanRef: z.string().min(1),
    noteBn: z.string().min(1),
  }),
  z.object({
    operation: z.literal('review_consignment_lot'),
    lotId: z.string().min(1),
    decision: z.enum(['approve', 'reject']),
    qcRejectedQty: z.number().int().min(0).optional(),
    noteBn: z.string().optional(),
  }),
  z.object({
    operation: z.literal('record_admin_consignment_intake'),
    variantId: z.string().min(1),
    dispatchedQty: z.number().int().min(1),
    qcRejectedQty: z.number().int().min(0).optional(),
    unitSupplierCostPoisha: z.number().int().min(100).optional(),
    challanRef: z.string().min(1),
    dispatchedAt: z.string().optional(),
    receivedAt: z.string().optional(),
    qcProofUrl: z.string().optional(),
    noteBn: z.string().min(1),
  }),
  z.object({
    operation: z.literal('submit_price_proposal'),
    variantId: z.string().min(1),
    proposedSupplierCostPoisha: z.number().int().min(100),
    proposedSalePricePoisha: z.number().int().min(100),
    reasonBn: z.string().min(2),
  }),
  z.object({
    operation: z.literal('resolve_price_proposal'),
    proposalId: z.string().min(1),
    decision: z.enum(['approved', 'rejected']),
  }),
  z.object({
    operation: z.literal('create_flash_campaign'),
    campaignCode: z.string().min(2),
    titleBn: z.string().min(2),
    variantId: z.string().min(1),
    flashDiscountPoisha: z.number().int().min(100),
    maxUnitsQuota: z.number().int().min(1),
  }),
  z.object({
    operation: z.literal('promote_matured_escrow'),
    forcePromoteAllLocked: z.boolean().optional(),
    vendorId: z.string().trim().min(1).max(64).optional(),
  }),
  z.object({
    operation: z.literal('release_order_escrow_early'),
    earlyRelease: z.object({
      vendorId: z.string().trim().min(1).max(64),
      orderNo: z.string().trim().min(1).max(80),
      expectedAmountPoisha: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      releaseAmountPoisha: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
      reasonBn: z.string().trim().min(10).max(400),
      totpCode: z.string().regex(/^\d{6}$/).optional(),
    }).strict(),
  }).strict(),
  z.object({
    operation: z.literal('upsert_supplier_offer'),
    variantId: z.string().min(1),
    vendorId: z.string().min(1),
    internalVendorSku: z.string().min(2),
    supplierCostPoisha: z.number().int().min(100),
    supplierProfitPoisha: z.number().int().min(0),
    salePricePoisha: z.number().int().min(100).optional(),
    priorityRank: z.number().int().min(1).max(20).optional(),
    leadTimeDays: z.number().int().min(1).max(30).optional(),
    stockAvailable: z.number().int().min(0),
  }),
  z.object({
    operation: z.literal('split_order_fulfillment_groups'),
    orderNo: z.string().min(1),
    allocationPolicy: z
      .enum([
        'priority_rank',
        'lowest_payable_highest_margin',
        'highest_stock',
      ])
      .optional(),
  }),
  z.object({
    operation: z.literal('create_ledger_reversal'),
    originalLedgerEntryId: z.string().min(1),
    correctedCreditPoisha: z.number().int().min(0),
    reasonBn: z.string().min(5),
  }),
  z.object({
    operation: z.literal('resolve_ledger_reversal'),
    reversalId: z.string().min(1),
    decision: z.enum(['approve', 'reject']),
    emergencySelfApprovalOverride: z.boolean().optional(),
    emergencyOverrideReasonBn: z.string().optional(),
    totpCode: z.string().optional(),
  }),
  z.object({
    operation: z.literal('execute_customer_refund'),
    orderNo: z.string().trim().min(1).max(64),
    refundChannel: z.enum(['bkash_manual', 'bank_transfer']),
    refundAmountPoisha: z.number().int().min(100),
    vendorClawbackPoisha: z.number().int().min(0).optional(),
    refundTrxId: z.string().trim().min(4).max(100),
    reasonBn: z.string().trim().min(3).max(1000),
  }),
  // Product & Category Studio Operations
  z.object({
    operation: z.literal('upsert_product'),
    product: z.object({
      productId: z.string().trim().max(100).optional(),
      vendorId: z.string().trim().min(1, 'ভেন্ডর সিলেক্ট করুন।').max(100),
      categoryId: z.string().trim().min(1, 'ক্যাটাগরি সিলেক্ট করুন।').max(100),
      nameBn: z.string().trim().min(1, 'বাংলা নাম আবশ্যক।').max(160),
      nameEn: z.string().trim().min(1, 'ইংরেজি নাম আবশ্যক।').max(160),
      slug: z.string().trim().max(120).optional(),
      descriptionBn: z.string().trim().min(1, 'বাংলা বিবরণ আবশ্যক।').max(4000),
      descriptionEn: z.string().trim().max(4000).optional(),
      isFeatured: z.boolean().optional(),
      isFreeDelivery: z.boolean().optional(),
      requiresAdvanceCourierCharge: z.boolean().optional(),
      customAdvanceDepositPoisha: z.number().int().nonnegative().max(100_000_000).optional(),
      lowStockThreshold: z.number().int().nonnegative().max(100_000).optional(),
      leadTimeDays: z.number().int().nonnegative().max(365).optional(),
      commissionOverrideBp: z.number().int().min(0).max(10_000).nullable().optional(),
      status: z.enum(['draft', 'active', 'archived']).optional(),
      images: z.array(z.string().trim().max(2048).refine(v => Boolean(v) && !v.startsWith('#') && safeStoreUrl(v), 'সঠিক HTTPS ছবির লিংক দিন।')).max(30).optional(),
      specs: z
        .array(
          z.object({
            labelBn: z.string().trim().max(100),
            labelEn: z.string().trim().max(100),
            valueBn: z.string().trim().max(240),
            valueEn: z.string().trim().max(240),
          }).strict()
        )
        .max(30)
        .optional(),
      variants: z
        .array(
          z.object({
            variantId: z.string().trim().max(100).optional(),
            internalVendorSku: z.string().trim().max(64).optional(),
            publicSku: z.string().trim().min(1, 'পাবলিক SKU আবশ্যক।').max(64),
            titleBn: z.string().trim().min(1, 'ভ্যারিয়েন্ট নাম আবশ্যক।').max(120),
            titleEn: z.string().trim().max(120).optional(),
            attributes: z.record(z.string().max(40), z.string().max(120)).optional(),
            imageUrl: z.string().trim().max(2048).refine(v => !v || (!v.startsWith('#') && safeStoreUrl(v)), 'সঠিক HTTPS ছবির লিংক দিন।').nullable().optional(),
            supplierCostPoisha: z.number().int().nonnegative().max(1_000_000_000),
            supplierProfitPoisha: z.number().int().nonnegative().max(1_000_000_000).optional(),
            supplierPayablePoisha: z.number().int().nonnegative().max(1_000_000_000).optional(),
            platformMarginPoisha: z.number().int().nonnegative().max(1_000_000_000),
            salePricePoisha: z.number().int().positive().max(1_000_000_000),
            mrpPricePoisha: z.number().int().nonnegative().max(1_000_000_000).optional(),
            stockOnHand: z.number().int().nonnegative().max(1_000_000),
            stockReserved: z.number().int().nonnegative().max(1_000_000).optional(),
            weightGrams: z.number().int().min(100, 'ওজন কমপক্ষে ১০০ গ্রাম হতে হবে।').max(100_000).optional(),
            barcode: z.string().trim().max(64).optional(),
            isActive: z.boolean().optional(),
          }).strict()
        )
        .min(1, 'কমপক্ষে একটি ভ্যারিয়েন্ট থাকা আবশ্যক।')
        .max(50),
      salesUnit: z.enum(SALES_UNITS).optional(),
      salesUnitLabel: z.string().trim().max(32).refine((value) => ![...value].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)).optional(),
    }).strict(),
  }).strict(),
  z.object({
    operation: z.literal('delete_product'),
    productId: z.string().trim().min(1, 'প্রোডাক্ট আইডি আবশ্যক।').max(100),
  }).strict(),
  z.object({
    operation: z.literal('set_product_status'),
    productId: z.string().trim().min(1, 'প্রোডাক্ট আইডি আবশ্যক।').max(100),
    status: z.enum(['draft', 'active', 'archived']),
  }).strict(),
  z.object({
    operation: z.literal('upsert_category'),
    category: z.object({
      id: z.string().trim().max(100).optional(),
      nameBn: z.string().trim().min(1, 'ক্যাটাগরি বাংলা নাম আবশ্যক।').max(160),
      nameEn: z.string().trim().min(1, 'ক্যাটাগরি ইংরেজি নাম আবশ্যক।').max(160),
      slug: z.string().trim().max(100).optional(),
      descriptionBn: z.string().trim().min(1, 'বিবরণ আবশ্যক।').max(2000),
      descriptionEn: z.string().trim().max(2000).optional(),
      iconName: z.string().trim().max(40).regex(/^[A-Za-z0-9_-]+$/, 'আইকন নাম বৈধ নয়।').optional(),
      imageUrl: z.string().trim().max(2048).refine(v => !v || (!v.startsWith('#') && safeStoreUrl(v)), 'সঠিক HTTPS ছবির লিংক দিন।').optional(),
      sortOrder: z.number().int().min(0).max(9999).optional(),
      isActive: z.boolean().optional(),
    }).strict(),
  }).strict(),
  // Customer Inquiries & About/Contact Page Content Operations
  z.object({
    operation: z.literal('update_inquiry_status'),
    inquiryId: z.string().min(1),
    status: z.enum(['unread', 'in_progress', 'replied', 'resolved']),
    adminNotes: z.string().max(4000).optional(),
    priority: z.enum(['low', 'normal', 'high']).optional(),
    assignedTo: z.string().max(100).nullable().optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
  }),
  z.object({
    operation: z.literal('update_about_contact_settings'),
    patch: z.object({
      titleBn: z.string().optional(),
      titleEn: z.string().optional(),
      subtitleBn: z.string().optional(),
      subtitleEn: z.string().optional(),
      storyTitleBn: z.string().optional(),
      storyTitleEn: z.string().optional(),
      storyParagraph1Bn: z.string().optional(),
      storyParagraph1En: z.string().optional(),
      storyParagraph2Bn: z.string().optional(),
      storyParagraph2En: z.string().optional(),
      warehouseAddressBn: z.string().optional(),
      warehouseAddressEn: z.string().optional(),
      helplineHoursBn: z.string().optional(),
      helplineHoursEn: z.string().optional(),
    }),
  }),
  z.object({
    operation: z.literal('review_manual_bkash'),
    orderNo: z.string().min(1),
    trxId: z.string().optional(),
    decision: z.enum(['under_review', 'approved', 'rejected', 'reversed']),
    reviewNoteBn: z.string().optional(),
    selfApprovalOverrideReasonBn: z.string().optional(),
  }),
  z.object({
    operation: z.literal('input_manual_mfs'),
    orderNo: z.string().min(1),
    provider: z.enum(['bkash', 'nagad', 'rocket']),
    senderPhone: z.string().min(11),
    trxId: z.string().min(4),
    amountTaka: z.number().positive().refine(value => Number.isSafeInteger(Math.round(value * 100)) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7, 'Amount must be in whole poisha'),
    autoVerify: z.boolean().optional(),
    reviewNoteBn: z.string().optional(),
    // The grid's MFS sheet has always sent `noteBn`; accept it instead of
    // silently dropping the operator's note.
    noteBn: z.string().optional(),
    // Auto-verifying your own entry trips maker-checker. A super admin may
    // proceed only by recording why.
    selfApprovalOverrideReasonBn: z.string().optional(),
  }),
  z.object({
    operation: z.literal('verify_advance'),
    orderNo: z.string().min(1),
    trxId: z.string().trim().min(4).max(64),
    // Optional when the claim already exists: the recorded amount is used.
    amountTaka: z
      .number()
      .positive()
      .refine(
        (v) => Number.isSafeInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-7,
        'Amount must be in whole poisha'
      )
      .optional(),
    senderPhone: z.string().trim().min(11).max(20).optional(),
    // Doubles as the audited maker-checker reason for the operator's own entry.
    reasonBn: z.string().trim().max(300).optional(),
  }),
  z.object({
    operation: z.literal('resolve_customer_refund'),
    refundId: z.string().min(1),
    decision: z.enum(['approve', 'reject']),
    emergencySelfApprovalOverride: z.boolean().optional(),
    emergencyOverrideReasonBn: z.string().optional(),
  }),
  z.object({
    operation: z.literal('upsert_manual_courier_parcel'),
    parcelId: z.string().trim().max(80).optional(),
    isStandalone: z.boolean(),
    orderNo: z.string().trim().max(80).nullable().optional(),
    courierProvider: z.enum([
      'pathao',
      'steadfast',
      'bd_post',
      'manual',
      'redx',
      'carrybee',
      'paperfly',
      'ecourier',
    ]),
    deliveryMethodBn: z.string().trim().min(2).max(120),
    consignmentId: z.string().trim().max(80).optional(),
    trackingCode: z.string().trim().max(80).optional(),
    districtId: z.number().int().min(1).max(64).nullable().optional(),
    districtNameBn: z.string().trim().max(80).optional(),
    upazilaId: z.number().int().min(1).nullable().optional(),
    upazilaNameBn: z.string().trim().max(80).optional(),
    destinationAddressBn: z.string().trim().max(400),
    dispatchedAt: z.string().trim().max(64).optional(),
    deliveredAt: z.string().trim().max(64).nullable().optional(),
    returnedAt: z.string().trim().max(64).nullable().optional(),
    collectableCodPoisha: z.number().int().min(0).max(100_000_000),
    courierChargePoisha: z.number().int().min(0).max(10_000_000),
    riderName: z.string().trim().max(100).nullable().optional(),
    riderPhone: z.string().trim().max(40).nullable().optional(),
    status: z.enum(['dispatched', 'in_transit', 'delivered', 'returned', 'settled']),
    proofRef: z.string().trim().max(120).nullable().optional(),
    proofUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (v) => !v || v.startsWith('https://') || v.startsWith('http://') || v.startsWith('/'),
        'প্রুফ লিংক অবশ্যই https://, http:// অথবা / হতে হবে।'
      )
      .nullable()
      .optional(),
    noteBn: z.string().trim().max(600).optional(),
    vendorIds: z.array(z.string().min(1)).optional(),
  }),
  z.object({
    operation: z.literal('record_manual_courier_remittance'),
    isStandalone: z.boolean(),
    parcelId: z.string().trim().max(80).nullable().optional(),
    orderNo: z.string().trim().max(80).nullable().optional(),
    courierProvider: z.enum([
      'pathao',
      'steadfast',
      'bd_post',
      'manual',
      'redx',
      'carrybee',
      'paperfly',
      'ecourier',
    ]),
    consignmentId: z.string().trim().max(80).optional(),
    settlementRef: z.string().trim().min(2).max(100),
    paymentChannelBn: z.string().trim().min(2).max(100),
    expectedCodPoisha: z.number().int().min(0).max(100_000_000),
    courierFeeDeductedPoisha: z.number().int().min(0).max(10_000_000),
    adjustmentPoisha: z.number().int().min(0).max(100_000_000).optional(),
    remittedAmountPoisha: z.number().int().min(0).max(100_000_000),
    settledAt: z.string().trim().max(64).optional(),
    proofUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (v) => !v || v.startsWith('https://') || v.startsWith('http://') || v.startsWith('/'),
        'প্রুফ লিংক অবশ্যই https://, http:// অথবা / হতে হবে।'
      )
      .nullable()
      .optional(),
    noteBn: z.string().trim().max(600).optional(),
  }),
  z.object({
    operation: z.literal('upsert_courier_claim'),
    claimId: z.string().trim().max(80).optional(),
    courierProvider: z.enum([
      'pathao',
      'steadfast',
      'bd_post',
      'manual',
      'redx',
      'carrybee',
      'paperfly',
      'ecourier',
    ]),
    orderNo: z.string().trim().max(80).nullable().optional(),
    parcelId: z.string().trim().max(80).nullable().optional(),
    consignmentId: z.string().trim().max(80).optional(),
    claimCategory: z
      .enum(['short_payment', 'overcharge', 'damaged', 'lost', 'rto_dispute', 'other'])
      .optional(),
    claimAmountPoisha: z.number().int().min(1).max(100_000_000),
    resolvedAmountPoisha: z.number().int().min(0).max(100_000_000).optional(),
    reasonBn: z.string().trim().min(3).max(600),
    resolutionNoteBn: z.string().trim().max(600).optional(),
    proofUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (v) => !v || v.startsWith('https://') || v.startsWith('http://') || v.startsWith('/'),
        'প্রুফ লিংক অবশ্যই https://, http:// অথবা / হতে হবে।'
      )
      .optional(),
    status: z.enum(['open', 'under_review', 'settled', 'rejected']).optional(),
  }),
  z.object({
    operation: z.literal('record_manual_vendor_ledger'),
    vendorId: z.string().min(1).max(64),
    orderNo: z.string().trim().max(80).nullable().optional(),
    escrowBucket: z.enum(['pending', 'locked', 'available']),
    direction: z.enum(['credit', 'debit']),
    amountPoisha: z.number().int().min(1).max(100_000_000),
    descriptionBn: z.string().trim().min(3).max(400),
    referenceNo: z.string().trim().max(100).nullable().optional(),
    paymentMethodBn: z.string().trim().max(100).nullable().optional(),
    proofUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (v) => !v || v.startsWith('https://') || v.startsWith('http://') || v.startsWith('/'),
        'প্রুফ লিংক অবশ্যই https://, http:// অথবা / হতে হবে।'
      )
      .nullable()
      .optional(),
    noteBn: z.string().trim().max(600).nullable().optional(),
    eventTimestamp: z.string().trim().max(64).optional(),
    holdDays: z.number().int().min(0).max(60).optional(),
  }),
  z.object({
    operation: z.literal('direct_vendor_payout'),
    vendorId: z.string().min(1).max(64),
    requestedAmountPoisha: z.number().int().min(100).max(100_000_000),
    feePoisha: z.number().int().min(0).max(10_000_000).optional(),
    payoutMethodBn: z.string().trim().min(2).max(100),
    payoutAccountNo: z.string().trim().min(2).max(80),
    senderAccountNo: z.string().trim().max(80).nullable().optional(),
    paymentTrxId: z.string().trim().min(3).max(100),
    proofUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (v) => !v || v.startsWith('https://') || v.startsWith('http://') || v.startsWith('/'),
        'প্রুফ লিংক অবশ্যই https://, http:// অথবা / হতে হবে।'
      )
      .nullable()
      .optional(),
    noteBn: z.string().trim().max(600).nullable().optional(),
    paidAt: z.string().trim().max(64).optional(),
    creditAndSettleIfInsufficient: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('update_order_courier_meta'),
    orderNo: z.string().min(1),
    customerName: z.string().trim().min(2).max(120).optional(),
    customerPhone: z.string().trim().min(11).max(20).optional(),
    divisionId: z.number().int().min(1).max(8).optional(),
    districtId: z.number().int().min(1).max(64).optional(),
    upazilaId: z.number().int().min(1).optional(),
    streetAddress: z.string().trim().min(2).max(350).optional(),
    landmark: z.string().trim().max(160).optional(),
    postCode: z
      .string()
      .trim()
      .max(10)
      .transform((val) => {
        const clean = normalizeDigits(val).replace(/\D/g, '').slice(0, 4);
        return clean || undefined;
      })
      .optional(),
    postOffice: z.string().trim().max(120).optional(),
    recipientCity: z.string().trim().max(80).optional(),
    recipientZone: z.string().trim().max(120).optional(),
    recipientArea: z.string().trim().max(300).optional(),
    pathaoItemType: z.enum(['parcel', 'document', 'fragile']).optional(),
    pathaoStoreName: z.string().trim().max(100).optional(),
    totalWeightGrams: z.number().int().min(50).max(50000).optional(),
    specialInstruction: z.string().trim().max(500).optional(),
    bdPostServiceType: z
      .preprocess((val) => {
        if (typeof val !== 'string') return val;
        const norm = val.trim().toLowerCase();
        if (norm === 'vpp_cod' || norm === 'vpp_parcel') return 'VPP_PARCEL';
        if (norm === 'gep') return 'GEP';
        if (norm === 'ems' || norm === 'ems_dak') return 'EMS_DAK';
        if (norm === 'registered_parcel') return 'REGISTERED_PARCEL';
        return val.trim().toUpperCase();
      }, z.enum(['GEP', 'VPP_PARCEL', 'REGISTERED_PARCEL', 'EMS_DAK']))
      .optional(),
    bdPostDeclaredValuePoisha: z.number().int().min(0).optional(),
    courierProvider: z
      .enum(['pathao', 'steadfast', 'bd_post', 'manual'])
      .optional(),
    customCourierName: z.string().trim().max(120).nullable().optional(),
    customTrackingUrl: z
      .string()
      .trim()
      .max(600)
      .refine(
        (v) => {
          if (!v) return true;
          try {
            const u = new URL(v);
            return u.protocol === 'https:' || u.protocol === 'http:';
          } catch {
            return false;
          }
        },
        'ট্র্যাকিং লিংক অবশ্যই সঠিক http:// বা https:// URL হতে হবে।'
      )
      .nullable()
      .optional(),
    autoSyncGeo: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('auto_sync_orders_geo'),
    orderNos: z.array(z.string().min(1)).optional(),
    overwriteExisting: z.boolean().optional(),
  }),
  z.object({
    operation: z.literal('preview_courier_bulk_csv'),
    format: z
      .enum(['pathao', 'steadfast', 'bd_post', 'redx', 'carrybee', 'paperfly', 'ecourier', 'generic'])
      .optional(),
    fromDate: z.string().trim().max(32).optional(),
    toDate: z.string().trim().max(32).optional(),
    statuses: z
      .array(
        z.enum([
          'pending_confirmation',
          'confirmed',
          'packed',
          'shipped',
          'out_for_delivery',
          'delivered',
          'return_initiated',
          'returned',
          'cancelled',
        ])
      )
      .optional(),
    courierFilter: z
      .enum(['all', 'pathao', 'steadfast', 'bd_post', 'manual', 'redx', 'carrybee', 'paperfly', 'ecourier'])
      .optional(),
    storeNameOverride: z.string().trim().max(100).optional(),
    forceIncludeFlagged: z.boolean().optional(),
    orderNosFilter: z.array(z.string().min(1)).optional(),
  }),
  // Customer Identity Governance, 24h Return Override, Refund Settlement & Review Moderation
  z.object({
    operation: z.literal('admin_request_customer_phone_otp'),
    customerId: z.string().trim().min(1).max(80),
    newPhone: z.string().trim().min(8).max(30),
  }),
  z.object({
    operation: z.literal('admin_update_customer_identity'),
    customerId: z.string().trim().min(1).max(80),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(8).max(30).optional(),
    email: z.string().trim().max(254).nullable().optional(),
    otpCode: z.string().trim().min(4).max(10).optional(),
    skipOtpOverride: z.boolean().optional(),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_reset_customer_password'),
    customerId: z.string().trim().min(1).max(80),
    temporaryPassword: z.string().min(8).max(128),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_set_customer_status'),
    customerId: z.string().trim().min(1).max(80),
    accountStatus: z.enum(['active', 'suspended', 'blocked']),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_disable_customer_2fa'),
    customerId: z.string().trim().min(1).max(80),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_update_return_window_hours'),
    returnWindowHours: z.number().int().min(1).max(720),
  }),
  z.object({
    operation: z.literal('admin_set_return_window_override'),
    orderNo: z.string().trim().min(1).max(60),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_settle_return_refund'),
    orderNo: z.string().trim().min(1).max(60),
    refundAmountPoisha: z.number().int().min(0).max(100_000_000),
    courierDeductionPoisha: z.number().int().min(0).max(10_000_000),
    reasonBn: z.string().trim().min(3).max(400),
    lineReturns: z
      .array(
        z.object({
          itemId: z.string().trim().max(80).optional(),
          variantId: z.string().trim().max(80).optional(),
          returnedQty: z.number().int().min(1).max(1000),
          refundedPoisha: z.number().int().min(0).max(100_000_000),
        }),
      )
      .max(100)
      .optional(),
  }),
  z.object({
    operation: z.literal('admin_moderate_customer_review'),
    reviewId: z.string().trim().min(1).max(80),
    moderationStatus: z.enum(['approved', 'hidden', 'pending']),
    noteBn: z.string().trim().max(400).optional(),
  }),
  z.object({
    operation: z.literal('admin_upsert_customer_address'),
    customerId: z.string().trim().min(1).max(80).optional(),
    customerPublicId: z.string().trim().min(1).max(80).optional(),
    guestPhone: z.string().trim().min(8).max(30).optional(),
    address: z.object({
      id: z.string().trim().max(80).optional(),
      addressType: z.enum(['home', 'office', 'business', 'other']),
      label: z.string().trim().min(1).max(80),
      recipientName: z.string().trim().max(120).optional(),
      deliveryPhone: z.string().trim().max(30).optional(),
      divisionId: z.number().int().positive().optional(),
      districtId: z.number().int().positive(),
      upazilaId: z.number().int().positive(),
      postCode: z.string().trim().max(10).optional(),
      postOffice: z.string().trim().max(80).optional(),
      recipientCity: z.string().trim().max(80).optional(),
      recipientZone: z.string().trim().max(80).optional(),
      recipientArea: z.string().trim().max(80).optional(),
      streetAddress: z.string().trim().min(6).max(300),
      landmark: z.string().trim().max(200).optional(),
      isDefault: z.boolean().optional(),
    }),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_delete_customer_address'),
    customerId: z.string().trim().min(1).max(80).optional(),
    customerPublicId: z.string().trim().min(1).max(80).optional(),
    guestPhone: z.string().trim().min(8).max(30).optional(),
    addressId: z.string().trim().min(1).max(80),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_upsert_guest_customer_profile'),
    currentPhone: z.string().trim().min(8).max(30),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(8).max(30).optional(),
    email: z.string().trim().max(254).nullable().optional(),
    alternatePhone: z.string().trim().max(30).nullable().optional(),
    reasonBn: z.string().trim().min(3).max(400),
  }),
  z.object({
    operation: z.literal('admin_register_guest_customer'),
    guestPhone: z.string().trim().min(8).max(30),
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(8).max(30).optional(),
    email: z.string().trim().max(254).nullable().optional(),
    temporaryPassword: z.string().min(8).max(128).optional(),
    reasonBn: z.string().trim().min(3).max(400),
  }),
]);

async function handlePOST(req: NextRequest) {
  try {
    // CRITICAL SECURITY FIX (Phase 1): Strictly require verified signed session token; NEVER fallback to 'usr-super-admin'
    const rawToken =
      req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
      extractAdminSessionTokenFromRequest(req);
    const session = verifyAdminSessionToken(rawToken);
    if (!session || session.purpose === 'enrollment') {
      return NextResponse.json(
        {
          success: false,
          errorBn: 'অননুমোদিত অ্যাক্সেস। অনুগ্রহ করে পুনরায় লগইন করুন (401 Unauthorized)।',
        },
        { status: 401 }
      );
    }

    const csrfCheck = verifyOriginAndCsrf(req, session);
    if (!csrfCheck.ok) {
      return NextResponse.json(
        { success: false, errorBn: csrfCheck.errorBn },
        { status: 403 }
      );
    }

    const ctx = getActorSecurityContext(session.userId);
    if (!ctx) {
      return NextResponse.json(
        { success: false, errorBn: 'অ্যাকাউন্ট নিষ্ক্রিয় অথবা পাওয়া যায়নি।' },
        { status: 401 }
      );
    }

    if (session.roleSlug !== ctx.roleSlug || !canAccessAdminWorkspace(ctx)) {
      return NextResponse.json({ success: false, errorBn: 'অ্যাডমিন ওয়ার্কস্পেসে প্রবেশের অনুমতি নেই।' }, { status: 403 });
    }

    const rawBody = await req.text();
    const sizeCheck = assertJsonBodySize(rawBody, 256 * 1024);
    if (!sizeCheck.ok) {
      return NextResponse.json(
        { success: false, errorBn: sizeCheck.errorBn },
        { status: 413 }
      );
    }

    // Cold-start guard: a brand-new runtime has no phase-4B document yet, so a
    // first-ever product save used to fail with "সক্রিয় ভেন্ডর পাওয়া যায়নি".
    // Reading the store seeds it inside this transaction before any mutation runs.
    readPhase4BStore();

    const rawParsed = JSON.parse(rawBody) as Record<string, unknown>;
    const body =
      rawParsed &&
      typeof rawParsed === 'object' &&
      !('operation' in rawParsed) &&
      typeof rawParsed.action === 'string'
        ? { ...rawParsed, operation: rawParsed.action }
        : rawParsed;
    const parsed = workspacePostSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        {
          success: false,
          errorBn: firstIssue?.message ?? 'অনুরোধের তথ্য সঠিক নয়।',
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    if (payload.operation === 'create_flash_campaign' &&
        getStorefrontConfig(readErpState().siteSettings).flashCampaignsEnabled !== true) {
      return NextResponse.json({
        success: false, code: 'FEATURE_QUARANTINED',
        errorBn: 'ফ্ল্যাশ-সেল ক্যাম্পেইন বন্ধ রাখা হয়েছে (D-08)।',
      }, { status: 403 });
    }

    if (payload.operation === 'order_grid_action' && payload.actionType === 'book_courier') {
      return NextResponse.json({ success: false, code: 'NOT_INTEGRATED', errorBn: 'যাচাইকৃত বুকিং adapter ছাড়া স্বয়ংক্রিয় কুরিয়ার বুকিং বন্ধ।' }, { status: 503 });
    }
    if (!canExecuteWorkspaceAction(ctx, payload.operation)) {
      return NextResponse.json({ success: false, errorBn: 'এই অ্যাকশনের অনুমতি নেই।' }, { status: 403 });
    }
    if (('provider' in payload && ['nagad', 'rocket'].includes(String(payload.provider))) ||
        ('courierProvider' in payload &&
          payload.courierProvider === 'redx' &&
          payload.operation !== 'upsert_manual_courier_parcel' &&
          payload.operation !== 'record_manual_courier_remittance' &&
          !getCourierProviderBySlugInternal('redx')?.isActive) ||
        ('paymentMethod' in payload && !['cod', 'bkash_manual'].includes(String(payload.paymentMethod))) ||
        (payload.operation === 'create_smart_order' &&
          !['cod', 'bkash_manual'].includes(String(payload.orderInput.paymentMethod)))) {
      return NextResponse.json({ success: false, errorBn: 'এই সেবায় নতুন কার্যক্রম অনুমোদিত নয়।' }, { status: 403 });
    }
    if (ctx.roleSlug !== 'super_admin' &&
        (payload.operation === 'update_full_order' ||
         (payload.operation === 'order_grid_action' && !['add_staff_note', 'log_call_status', 'log_call_attempt'].includes(payload.actionType)))) {
      return NextResponse.json({ success: false, errorBn: 'আর্থিক বা পূর্ণ অর্ডার পরিবর্তনে অ্যাডমিন প্রয়োজন।' }, { status: 403 });
    }

    // Phase 4A Handlers
    if (payload.operation === 'lookup_phone') {
      const history = lookupCustomerHistoryByPhone(ctx, payload.phone);
      return NextResponse.json({ success: true, history });
    }

    if (payload.operation === 'create_smart_order') {
      const res = createSmartAdminOrder(ctx, {
        ...payload.orderInput,
        duplicateOverrideReason: payload.duplicateOverrideReason,
        customDiscountPoisha: payload.customDiscountPoisha,
      });
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'order_grid_action') {
      // Auto-Booking Trigger: when marking orders "Out for Delivery" without an existing consignment/tracking code,
      // book via the assigned (or default) active API courier if auto-book is enabled and credentials are configured.
      if (payload.actionType === 'update_status' && payload.newStatus === 'out_for_delivery') {
        const erpSnapshot = readErpState();
        const autoBookResults: Array<{ orderNo: string; ok: boolean; messageBn: string }> = [];
        const remainingOrderNos: string[] = [];

        for (const reqOrderNo of payload.orderNos) {
          const ord = erpSnapshot.orders.find(
            (o) => o.orderNo.toUpperCase() === reqOrderNo.trim().toUpperCase()
          );
          if (!ord || ord.consignmentId?.trim() || ord.trackingCode?.trim()) {
            remainingOrderNos.push(reqOrderNo);
            continue;
          }
          const slug = (
            payload.courierSlug ||
            ord.courierSlug ||
            (ord.courierProvider && ord.courierProvider !== 'manual' ? ord.courierProvider : '') ||
            getDefaultCourierProviderInternal().slug
          )
            .trim()
            .toLowerCase();
          const provider = getCourierProviderBySlugInternal(slug);
          const publicProvider = provider ? toCourierProviderPublicDTO(provider) : null;

          if (
            provider &&
            publicProvider &&
            provider.mode === 'api' &&
            provider.isActive &&
            provider.settings.autoBookOnOutForDelivery &&
            publicProvider.hasCredentials
          ) {
            const booked = await autoBookOrderWithCourier(ctx, ord.orderNo, {
              courierSlug: provider.slug,
              advanceToOutForDelivery: true,
            });
            autoBookResults.push({
              orderNo: ord.orderNo,
              ok: booked.success,
              messageBn: booked.success ? booked.messageBn : booked.errorBn || booked.messageBn,
            });
          } else {
            remainingOrderNos.push(reqOrderNo);
          }
        }

        if (autoBookResults.length > 0) {
          const gridRes =
            remainingOrderNos.length > 0
              ? executeOrderGridAction(ctx, { ...payload, orderNos: remainingOrderNos })
              : { success: true, results: [] as Array<{ orderNo: string; ok: boolean; messageBn: string }> };
          const combinedResults = [...autoBookResults, ...(gridRes.results ?? [])];
          const allOk = combinedResults.every((r) => r.ok);
          return NextResponse.json(
            {
              success: allOk,
              results: combinedResults,
              errorBn: allOk ? undefined : combinedResults.find((r) => !r.ok)?.messageBn,
            },
            { status: allOk ? 200 : 400 }
          );
        }
      }

      const res = executeOrderGridAction(ctx, payload);
      if (payload.actionType === 'update_status' && payload.newStatus === 'delivered') {
        autoPromoteEligibleEscrowSafe({ trigger: 'order_delivered' });
      }
      return NextResponse.json(res);
    }

    if (payload.operation === 'update_full_order') {
      const res = updateFullOrderDetails(ctx, payload);
      if (res.success && payload.status === 'delivered') {
        autoPromoteEligibleEscrowSafe({ trigger: 'order_delivered', orderNo: payload.orderNo });
      }
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_order_courier_meta') {
      const res = updateOrderCourierMeta(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'auto_sync_orders_geo') {
      const res = autoSyncOrdersCourierGeo(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'preview_courier_bulk_csv') {
      const bundle = generateCourierBulkExport({
        format: payload.format,
        fromDate: payload.fromDate,
        toDate: payload.toDate,
        statuses: payload.statuses,
        courierFilter: payload.courierFilter,
        storeNameOverride: payload.storeNameOverride,
        forceIncludeFlagged: payload.forceIncludeFlagged,
        orderNosFilter: payload.orderNosFilter,
      });
      return NextResponse.json({ success: true, bundle });
    }

    if (payload.operation === 'record_dispatched_message') {
      const p4cStore = readPhase4CStore();
      const adminStore = readAdminStore();
      const channelLabel: 'wa.me (Free)' | 'sms: (Free)' =
        payload.channel === 'sms_app' ? 'sms: (Free)' : 'wa.me (Free)';
      // Redact bearer tracking tokens before saving to message history.
      const redactedMessage = payload.messageText.replace(
        /https:\/\/[^\s]+\/order-tracking\/[^\s]+/g,
        '[tracking link redacted]'
      );

      const logRecord: MessageDispatchLogRecord = {
        id: `msg-${Date.now()}-${cryptoRandomInt(100, 999)}`,
        orderNo: payload.orderNo.trim().slice(0, 64),
        eventKey: payload.eventKey,
        channel: channelLabel,
        recipientPhone: payload.recipientPhone.trim(),
        renderedMessage: redactedMessage,
        deepLinkUrl: '',
        // Opening WhatsApp / SMS app or copying is a handoff, not proof of delivery.
        status: 'ready_deep_link',
        createdAt: new Date().toISOString(),
      };

      p4cStore.messageLogs.unshift(logRecord);
      writePhase4CStore(p4cStore);

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'CUSTOMER_MESSAGE_DISPATCHED',
        targetType: 'order',
        targetId: logRecord.orderNo,
        summaryBn: `${ctx.username} কর্তৃক ${logRecord.orderNo} অর্ডারের গ্রাহককে ${channelLabel}-এ মেসেজ হ্যান্ডঅফ রেকর্ড করা হয়েছে (${payload.channel})।`,
        metadata: {
          channel: payload.channel,
          phone: logRecord.recipientPhone,
          eventKey: payload.eventKey,
        },
      });
      writeAdminStore(adminStore);

      return NextResponse.json({ success: true, logRecord });
    }

    if (payload.operation === 'create_user') {
      if (payload.roleSlug === 'vendor') {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'ভেন্ডর লগইন অ্যাকাউন্ট শুধুমাত্র ভেন্ডরস প্রোফাইল থেকেই তৈরি করা যাবে।',
          },
          { status: 403 }
        );
      }
      const res = createAdminUserBySuperAdmin(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'update_user_profile') {
      const existingTarget = readAdminStore().users.find(
        (u) => u.userId === payload.targetUserId
      );
      if (existingTarget?.roleSlug === 'vendor' || payload.roleSlug === 'vendor') {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'ভেন্ডর অ্যাকাউন্ট শুধুমাত্র ভেন্ডরস প্রোফাইল থেকেই পরিচালনা করা যাবে।',
          },
          { status: 403 }
        );
      }
      const res = updateAdminUserBySuperAdmin(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'reset_user_security') {
      const existingTarget = readAdminStore().users.find(
        (u) => u.userId === payload.targetUserId
      );
      if (existingTarget?.roleSlug === 'vendor') {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'ভেন্ডর পাসওয়ার্ড ও 2FA শুধুমাত্র ভেন্ডরস প্রোফাইল থেকেই সেট বা রিসেট করা যাবে।',
          },
          { status: 403 }
        );
      }
      const res = adminResetUserSecurity(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'upsert_role_matrix') {
      const res = upsertCustomRolePermissionMatrix(ctx, {
        ...payload,
        moduleUpdates: payload.moduleUpdates?.map((m) => ({
          ...m,
          moduleKey: m.moduleKey as PermissionModuleKey,
        })),
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    // Phase 4B Handlers
    if (payload.operation === 'generate_print_slips') {
      const res = generateOrderPrintSlips(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_print_config') {
      const res = updatePrintTemplateConfig(ctx, payload.patch);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_print_design') {
      const res = updatePrintDesignSettings(ctx, payload.patch);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_order_packaging') {
      if (!hasModulePermission(ctx, 'packaging', 'update')) {
        return NextResponse.json({ success: false, errorBn: 'প্যাকেজিং তথ্য আপডেট করার অনুমতি নেই।' }, { status: 403 });
      }
      const knownOrder = readErpState().orders.some((order) => order.orderNo === payload.orderNo);
      if (!knownOrder) {
        return NextResponse.json({ success: false, errorBn: 'অর্ডারটি পাওয়া যায়নি।' }, { status: 400 });
      }
      const res = updateOrderPackaging(ctx, payload.orderNo, payload.patch);
      if (!res.success) return NextResponse.json(res, { status: 400 });
      const adminStore = readAdminStore();
      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'ORDER_PACKAGING_UPDATED',
        targetType: 'order',
        targetId: payload.orderNo,
        summaryBn: `অর্ডার ${payload.orderNo}-এর প্যাকেজিং তথ্য আপডেট হয়েছে।`,
        metadata: { changed: Object.keys(payload.patch), status: payload.patch.status ?? null },
      });
      writeAdminStore(adminStore);
      return NextResponse.json({ success: true, packaging: readOrderPackaging(payload.orderNo) });
    }

    if (payload.operation === 'upsert_courier_config') {
      const res = upsertCourierConfig(ctx, payload.provider, payload.patch);
      if (!res.success) return NextResponse.json(res, { status: 400 });
      const adminStore = readAdminStore();
      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'COURIER_CONFIG_UPDATED',
        targetType: 'system',
        targetId: `courier_config:${payload.provider}`,
        summaryBn: `${payload.provider} কুরিয়ার কনফিগারেশন আপডেট করা হয়েছে।`,
        metadata: { provider: payload.provider, changed: Object.keys(payload.patch) },
      });
      writeAdminStore(adminStore);
      return NextResponse.json({ success: true, config: getCourierConfig(payload.provider) });
    }

    if (payload.operation === 'upsert_district_rate') {
      const res = upsertDistrictDeliveryRateOverride(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'bulk_upsert_district_rates') {
      const res = bulkUpsertDistrictDeliveryRates(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'create_pickup_batch') {
      const res = createPickupBatchAndManifest(ctx, payload);
      return NextResponse.json({ ...res, code: res.success ? undefined : 'NOT_INTEGRATED' }, { status: res.success ? 201 : 503 });
    }

    if (payload.operation === 'confirm_batch_handover') {
      const res = confirmBatchHandoverShipped(ctx, payload);
      return NextResponse.json({ ...res, code: res.success ? undefined : 'NOT_INTEGRATED' }, { status: res.success ? 200 : 503 });
    }

    if (payload.operation === 'settle_courier_remittance') {
      const res = recordCourierRemittanceSettlement(ctx, payload);
      return NextResponse.json({ ...res, code: res.success ? undefined : 'UNSAFE_LEGACY_WORKFLOW' }, { status: res.success ? 201 : 503 });
    }

    if (payload.operation === 'process_four_way_return') {
      const res = processFourWayOrderReturn(ctx, payload);
      return NextResponse.json({ ...res, code: res.success ? undefined : 'UNSAFE_LEGACY_WORKFLOW' }, { status: res.success ? 200 : 503 });
    }

    if (payload.operation === 'request_vendor_payout') {
      const res = requestVendorPayout(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'resolve_vendor_payout') {
      const res = resolveVendorPayoutRequest(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'audit_vendor_closure') {
      const res = auditAndCloseVendorContract(ctx, payload.vendorId);
      return NextResponse.json(res, { status: res.canClose ? 200 : 400 });
    }

    // Phase 4C Handlers
    if (payload.operation === 'receive_qc_stock') {
      const res = receiveConsignmentStockWithQc(ctx, {
        variantId: payload.variantId,
        addedUnits: payload.receivedQty,
        qcProofUrl: payload.qcProofUrl,
        noteBn: payload.noteBn,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'add_expense_or_ad') {
      const res = addExpenseOrAdSpendEntry(ctx, {
        category: payload.category,
        sourceChannel: payload.sourceChannel,
        campaignName: payload.campaignName,
        amountPoisha: payload.amountPoisha,
        expenseDate:
          payload.expenseDate ?? dayKeyDhaka(Date.now()),
        isRecurring: payload.isRecurring ?? false,
        noteBn: payload.noteBn,
      });
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'upsert_promo_code') {
      const res = upsertPromoCodeRule(ctx, {
        code: payload.code,
        titleBn: payload.code,
        discountType: payload.discountType,
        discountValue: payload.value,
        minOrderAmountPoisha: payload.minOrderSubtotalPoisha,
        maxDiscountCapPoisha: payload.maxDiscountCapPoisha ?? null,
        vendorIdScope: null,
        isActive: payload.isActive,
        expiresAt: payload.expiresAt,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'upsert_blacklist') {
      const res = upsertCustomerBlacklist(ctx, {
        phone: payload.phone,
        reasonBn: payload.reasonBn ?? '',
        remove: payload.action === 'remove',
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_message_template') {
      const res = updateMessageTemplateAndTrigger(ctx, {
        eventKey: payload.eventKey,
        templateBn: payload.templateBn ?? '',
        templateEn: payload.templateEn ?? '',
        waMeFreeEnabled: payload.waMeFreeEnabled ?? true,
        smsLinkFreeEnabled: payload.smsLinkFreeEnabled ?? true,
        whatsappCloudPaidEnabled: payload.whatsappCloudPaidEnabled ?? false,
        httpSmsGatewayEnabled: payload.httpSmsGatewayEnabled ?? false,
        emailResendEnabled: payload.emailResendEnabled ?? false,
        delayMinutes: payload.delayMinutes ?? 0,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'preview_order_message') {
      const res = renderOrderMessagePreview(ctx, {
        orderNo: payload.orderNo,
        eventKey: payload.eventKey,
        locale: 'bn',
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'toggle_automation_rule') {
      const res = toggleAutomationRuleOrKillSwitch(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'simulate_automation_rule') {
      const res = executeAutomationRuleSimulation(ctx, {
        ruleId: payload.ruleId,
        sampleOrderNo: payload.sampleOrderNo ?? 'ORD-261106-0001',
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'trigger_sheets_sync') {
      const res = await executeGoogleSheetsOneWaySync(ctx, payload.mode);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'save_or_revoke_credential') {
      const res = saveOrRevokeEncryptedCredential(ctx, {
        keyName: payload.keyName,
        rawSecretValue: payload.rawSecretValue,
        revoke: payload.action === 'revoke',
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_notification_email_settings') {
      const res = updateNotificationEmailSettings(ctx, {
        enabled: payload.enabled,
        adminEmail: payload.adminEmail,
        fromEmail: payload.fromEmail,
        events: payload.events,
        resendEnabled: payload.resendEnabled,
        brevoEnabled: payload.brevoEnabled,
        primaryProvider: payload.primaryProvider,
        fallbackEnabled: payload.fallbackEnabled,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'send_test_notification_email') {
      const res = await sendTestAdminEmail(ctx, { provider: payload.provider });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_storefront_content') {
      const res = updateStorefrontContent(ctx, payload.content);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_about_page_cms') {
      const res = updateAboutPageCms(ctx, payload.content);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_branding_thresholds') {
      const res = updateSiteBrandingAndThresholds(ctx, payload.patch);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'sync_courier_tracking') {
      const res = syncAllCourierTrackingStatuses(ctx);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'run_scheduled_job_now') {
      const res = runScheduledJobNow(ctx, payload.jobKey);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    // Phase 5 Handlers
    if (payload.operation === 'run_phase5_audit') {
      const auditReport = runPhase5PreLaunchAudit();
      return NextResponse.json({ success: true, auditReport });
    }

    if (payload.operation === 'inspect_role_sanitization') {
      const inspection = simulateRoleFieldSanitization(
        payload.roleSlug as SystemRoleSlug
      );
      return NextResponse.json({ success: true, inspection });
    }

    if (payload.operation === 'run_consignment_lifecycle_dry_run') {
      const simulation = runConsignmentLifecycleDryRun({
        variantId: payload.variantId,
        districtId: payload.districtId,
        promoDiscountPoisha: payload.promoDiscountPoisha,
      });
      return NextResponse.json({ success: true, simulation });
    }

    // Phase 6 Handlers
    if (payload.operation === 'recover_abandoned_cart') {
      const res = recoverAbandonedCartToOrder(ctx, payload.cartId);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'record_cart_reminder') {
      const res = recordAbandonedCartReminderSent(
        ctx,
        payload.cartId,
        payload.channel
      );
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'simulate_courier_webhook') {
      const res = processCourierWebhookPayload(ctx, {
        provider: payload.provider,
        orderNo: payload.orderNo,
        rawStatus: payload.rawStatus,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'reconcile_courier_csv') {
      const res = parseAndReconcileCourierRemittanceCsv(ctx, {
        provider: payload.provider,
        settlementBatchRef: payload.settlementBatchRef,
        csvText: payload.csvText,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'moderate_product_review') {
      const res = moderateProductReview(ctx, {
        reviewId: payload.reviewId,
        decision: payload.decision,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'create_system_backup_snapshot') {
      const res = generateSystemBackupSnapshot(ctx);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    // Phase 7 Handlers
    if (payload.operation === 'submit_consignment_lot') {
      const res = submitConsignmentDispatchLot(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'review_consignment_lot') {
      const res = reviewConsignmentDispatchLot(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'record_admin_consignment_intake') {
      const res = recordAdminConsignmentIntake(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'submit_price_proposal') {
      const res = submitVendorPriceProposal(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'resolve_price_proposal') {
      const res = resolveVendorPriceProposal(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'create_flash_campaign') {
      const res = createMarginSafeFlashCampaign(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'promote_matured_escrow') {
      const res = promoteMaturedEscrowEntriesBatch(
        ctx,
        Boolean(payload.forcePromoteAllLocked),
        undefined,
        { vendorId: payload.vendorId, triggerSource: 'admin_manual' }
      );
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'release_order_escrow_early') {
      const res = promoteMaturedEscrowEntriesBatch(
        ctx,
        false,
        payload.earlyRelease,
        { triggerSource: 'admin_manual' }
      );
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'upsert_supplier_offer') {
      const res = upsertSupplierProductOffer(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'split_order_fulfillment_groups') {
      const res = splitOrderIntoVendorFulfillmentGroups(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'create_ledger_reversal') {
      const res = createLedgerReversalRequest(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'resolve_ledger_reversal') {
      const res = resolveLedgerReversalRequest(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'execute_customer_refund') {
      const res = executeCustomerRefundWorkflow(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    // Product & Category Studio Handlers
    if (payload.operation === 'upsert_product') {
      // Permission check: vendor can only manage their own products
      if (ctx.roleSlug === 'vendor' && ctx.vendorId && payload.product.vendorId !== ctx.vendorId) {
        return NextResponse.json(
          { success: false, errorBn: 'আপনি শুধুমাত্র আপনার নিজস্ব পণ্য পরিবর্তন করতে পারবেন।' },
          { status: 403 }
        );
      }

      const res = upsertAdminProduct(payload.product);
      if (res.success && res.product) {
        const adminStore = readAdminStore();
        appendImmutableAuditLog(adminStore, {
          actorUserId: ctx.userId,
          actorUsername: ctx.username,
          actorRole: ctx.roleSlug,
          actionCode: payload.product.productId ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED',
          targetType: 'product',
          targetId: res.product.productId,
          summaryBn: `পণ্য "${res.product.nameBn}" ${payload.product.productId ? 'আপডেট' : 'তৈরি'} করা হয়েছে (${res.product.variants.length}টি ভ্যারিয়েন্টসহ)।`,
          metadata: { nameEn: res.product.nameEn },
        });
        writeAdminStore(adminStore);
      }
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'set_product_status') {
      if (ctx.roleSlug === 'vendor') {
        return NextResponse.json(
          { success: false, errorBn: 'ভেন্ডর অ্যাকাউন্ট থেকে পণ্য প্রকাশ/ড্রাফট পরিবর্তন অনুমোদিত নয়।' },
          { status: 403 }
        );
      }

      const res = setAdminProductStatus(payload.productId, payload.status);
      if (res.success) {
        const adminStore = readAdminStore();
        appendImmutableAuditLog(adminStore, {
          actorUserId: ctx.userId,
          actorUsername: ctx.username,
          actorRole: ctx.roleSlug,
          actionCode: payload.status === 'active' ? 'PRODUCT_PUBLISHED' : 'PRODUCT_STATUS_CHANGED',
          targetType: 'product',
          targetId: payload.productId,
          summaryBn:
            payload.status === 'active'
              ? `পণ্য আইডি ${payload.productId} ওয়েবসাইটে প্রকাশ (সক্রিয়) করা হয়েছে।`
              : `পণ্য আইডি ${payload.productId} এর স্ট্যাটাস "${payload.status}" করা হয়েছে।`,
          metadata: { status: payload.status },
        });
        writeAdminStore(adminStore);
      }
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'delete_product') {
      if (ctx.roleSlug === 'vendor') {
        return NextResponse.json(
          { success: false, errorBn: 'ভেন্ডর অ্যাকাউন্ট থেকে পণ্য ডিলিট অনুমোদিত নয়।' },
          { status: 403 }
        );
      }

      const res = deleteAdminProduct(payload.productId);
      if (res.success) {
        const adminStore = readAdminStore();
        appendImmutableAuditLog(adminStore, {
          actorUserId: ctx.userId,
          actorUsername: ctx.username,
          actorRole: ctx.roleSlug,
          actionCode: 'PRODUCT_ARCHIVED',
          targetType: 'product',
          targetId: payload.productId,
          summaryBn: `পণ্য আইডি ${payload.productId} আর্কাইভ করা হয়েছে (অর্ডার ও স্টক ইতিহাস সংরক্ষিত)।`,
          metadata: { archived: true },
        });
        writeAdminStore(adminStore);
      }
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'upsert_category') {
      if (ctx.roleSlug === 'vendor') {
        return NextResponse.json(
          { success: false, errorBn: 'শুধুমাত্র অ্যাডমিন ক্যাটাগরি পরিচালনা করতে পারেন।' },
          { status: 403 }
        );
      }

      const res = upsertAdminCategory(payload.category);
      if (res.success && res.category) {
        const adminStore = readAdminStore();
        appendImmutableAuditLog(adminStore, {
          actorUserId: ctx.userId,
          actorUsername: ctx.username,
          actorRole: ctx.roleSlug,
          actionCode: 'CATEGORY_CONFIG_UPDATED',
          targetType: 'system',
          targetId: res.category.id,
          summaryBn: `ক্যাটাগরি "${res.category.nameBn}" সংরক্ষিত হয়েছে।`,
          metadata: { slug: res.category.slug },
        });
        writeAdminStore(adminStore);
      }
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'update_inquiry_status') {
      if (ctx.roleSlug !== 'super_admin') {
        return NextResponse.json({ success: false, errorBn: 'শুধু সুপার অ্যাডমিন যোগাযোগ বার্তা পরিচালনা করতে পারেন।' }, { status: 403 });
      }
      const adminStore = readAdminStore();
      if (payload.assignedTo && !adminStore.users.some(user => user.username === payload.assignedTo && user.isActive && user.roleSlug === 'super_admin')) {
        return NextResponse.json({ success: false, errorBn: 'সক্রিয় সুপার অ্যাডমিন নির্বাচন করুন।' }, { status: 400 });
      }
      const res = updateCustomerInquiryStatus(payload.inquiryId, payload.status, payload.adminNotes, {
        priority: payload.priority, assignedTo: payload.assignedTo,
        expectedRevision: payload.expectedRevision, actor: ctx.username,
      });
      if (res.success) {
        appendImmutableAuditLog(adminStore, {
          actorUserId: ctx.userId, actorUsername: ctx.username, actorRole: ctx.roleSlug,
          actionCode: 'CUSTOMER_INQUIRY_UPDATED', targetType: 'system', targetId: payload.inquiryId,
          summaryBn: 'গ্রাহক যোগাযোগ বার্তার কাজের অবস্থা হালনাগাদ হয়েছে।',
          metadata: { status: payload.status, priority: payload.priority, assignedTo: payload.assignedTo, noteChanged: res.inquiry?.activity?.at(-1)?.noteChanged ?? false },
        });
        writeAdminStore(adminStore);
      }
      return NextResponse.json(res, { status: res.success ? 200 : res.conflict ? 409 : 400 });
    }

    if (payload.operation === 'update_about_contact_settings') {
      if (!hasModulePermission(ctx, 'settings_control_center', 'update')) {
        return NextResponse.json(
          { success: false, errorBn: 'শুধুমাত্র অ্যাডমিন সাইট সেটিংস পরিবর্তন করতে পারেন।' },
          { status: 403 }
        );
      }
      const res = updateAboutContactPageSettings(payload.patch);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'review_manual_bkash') {
      if (!hasModulePermission(ctx, 'orders', 'update')) {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'ম্যানুয়াল বিকাশ ভেরিফিকেশনের অনুমতি আপনার রোলের নেই।',
          },
          { status: 403 }
        );
      }
      const overrideReason = payload.selfApprovalOverrideReasonBn?.trim();
      const selfApprovalOverride =
        Boolean(overrideReason && overrideReason.length >= 5) &&
        ctx.roleSlug === 'super_admin';
      // REG-035 defense-in-depth: block resurrecting rejected/reversed bKash claims
      // and enforce cross-order TrxID uniqueness at the HTTP boundary as well.
      const preReviewErp = readErpState();
      const normOrderNo = payload.orderNo.trim().toUpperCase();
      const normTrxId = payload.trxId?.trim().toUpperCase();
      const matchingSubs = (preReviewErp.manualBkashSubmissions ?? []).filter(
        (s) =>
          s.orderNo.toUpperCase() === normOrderNo &&
          (!normTrxId || s.trxId.trim().toUpperCase() === normTrxId)
      );
      const targetSub =
        matchingSubs.find((s) => s.status !== 'rejected' && s.status !== 'reversed' && s.status !== 'approved') ??
        matchingSubs[0];
      if (
        targetSub &&
        (targetSub.status === 'rejected' || targetSub.status === 'reversed') &&
        (payload.decision === 'under_review' || payload.decision === 'approved')
      ) {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'প্রত্যাখ্যাত বা রিভার্সকৃত বিকাশ ক্লেইম পুনরায় অনুমোদন বা পর্যালোচনায় নেওয়া যাবে না।',
          },
          { status: 400 }
        );
      }
      if (
        targetSub &&
        (payload.decision === 'approved' || payload.decision === 'under_review')
      ) {
        const trxConflict = findDuplicateBkashTrxId(
          preReviewErp,
          targetSub.trxId,
          targetSub.orderNo
        );
        if (trxConflict) {
          return NextResponse.json(
            {
              success: false,
              errorBn: `এই বিকাশ TrxID (${trxConflict.trxId}) ইতিমধ্যে অর্ডার ${trxConflict.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`,
            },
            { status: 400 }
          );
        }
      }
      const res = reviewManualBkashSubmission(ctx, {
        orderNo: payload.orderNo,
        trxId: payload.trxId,
        decision: payload.decision,
        reviewNoteBn: payload.reviewNoteBn,
        selfApprovalOverride,
        selfApprovalOverrideReasonBn: selfApprovalOverride
          ? overrideReason
          : undefined,
      });
      if (res.success && res.submission) {
        const adminStore = readAdminStore();
        appendImmutableAuditLog(adminStore, {
          actorUserId: ctx.userId,
          actorUsername: ctx.username,
          actorRole: ctx.roleSlug,
          actionCode: `MANUAL_BKASH_${payload.decision.toUpperCase()}`,
          targetType: 'order',
          targetId: res.submission.orderNo,
          summaryBn: `অর্ডার ${res.submission.orderNo}-এর বিকাশ TrxID (${res.submission.trxId}) "${payload.decision}" হিসেবে নিষ্পত্তি হয়েছে।`,
          metadata: {
            submissionId: res.submission.submissionId,
            trxId: res.submission.trxId,
            decision: payload.decision,
            selfApprovalOverride,
          },
        });
        writeAdminStore(adminStore);
      }
      return NextResponse.json(
        {
          ...res,
          makerCheckerBlocked:
            !res.success && /মেকার-চেকার/.test(res.errorBn ?? ''),
        },
        { status: res.success ? 200 : 400 }
      );
    }

    if (payload.operation === 'input_manual_mfs') {
      if (!hasModulePermission(ctx, 'orders', 'update')) {
        return NextResponse.json(
          {
            success: false,
            errorBn:
              'ম্যানুয়াল MFS পেমেন্ট ইনপুট ও ভেরিফাই করার অনুমতি আপনার রোলের নেই।',
          },
          { status: 403 }
        );
      }
      const normPhone = normalizeBdPhone(payload.senderPhone);
      if (!normPhone) {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন।',
          },
          { status: 400 }
        );
      }

      const idempKey = `admin_mfs_${payload.orderNo}_${payload.trxId.trim()}`;
      let amountPoisha: number;
      try {
        amountPoisha = parseTakaStringToPoisha(String(payload.amountTaka));
      } catch {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'সঠিক টাকার পরিমাণ দিন (সর্বোচ্চ ২ দশমিক পয়সা)।',
          },
          { status: 400 }
        );
      }
      if (amountPoisha <= 0) {
        return NextResponse.json(
          {
            success: false,
            errorBn: 'সঠিক টাকার পরিমাণ দিন (সর্বোচ্চ ২ দশমিক পয়সা)।',
          },
          { status: 400 }
        );
      }
      const subRes = submitManualBkashPayment({
        orderNo: payload.orderNo,
        senderPhone: normPhone,
        trxId: payload.trxId.trim(),
        provider: payload.provider,
        submittedAmountPoisha: amountPoisha,
        idempotencyKey: idempKey,
        submittedByRole: ctx.roleSlug,
        submittedByUsername: ctx.username,
      });

      if (!subRes.success || !subRes.submission) {
        return NextResponse.json(
          {
            success: false,
            errorBn: subRes.errorBn ?? 'MFS পেমেন্ট রেকর্ড করা যায়নি।',
          },
          { status: 400 }
        );
      }

      // If autoVerify is requested, immediately approve the submission
      const overrideReason = payload.selfApprovalOverrideReasonBn?.trim();
      const selfApprovalOverride =
        Boolean(overrideReason && overrideReason.length >= 5) &&
        ctx.roleSlug === 'super_admin';

      if (payload.autoVerify) {
        const verifyRes = reviewManualBkashSubmission(
          ctx,
          {
            orderNo: payload.orderNo,
            trxId: payload.trxId.trim(),
            decision: 'approved',
            reviewNoteBn:
              payload.reviewNoteBn ||
              payload.noteBn ||
              `এডমিন (${ctx.username}) দ্বারা সরাসরি ইনপুট ও অনুমোদন সম্পন্ন।`,
            selfApprovalOverride,
            selfApprovalOverrideReasonBn: selfApprovalOverride
              ? overrideReason
              : undefined,
          }
        );

        if (!verifyRes.success) {
          return NextResponse.json(
            {
              success: false,
              errorBn:
                verifyRes.errorBn ?? 'পেমেন্ট জমা হয়েছে তবে অনুমোদন করা যায়নি।',
              submission: subRes.submission,
              // Tell the UI it can offer the override instead of a dead end.
              makerCheckerBlocked: /মেকার-চেকার/.test(verifyRes.errorBn ?? ''),
            },
            { status: 400 }
          );
        }
      }

      const adminStore = readAdminStore();
      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: `MFS_INPUT_${payload.provider.toUpperCase()}`,
        targetType: 'order',
        targetId: payload.orderNo,
        summaryBn: `অর্ডার ${payload.orderNo}-এ ${payload.provider.toUpperCase()} TrxID (${payload.trxId}) দিয়ে ৳${payload.amountTaka} ইনপুট ${payload.autoVerify ? 'ও ভেরিফাই' : ''} করা হয়েছে।`,
        metadata: {
          provider: payload.provider,
          trxId: payload.trxId,
          amountTaka: payload.amountTaka,
          autoVerify: Boolean(payload.autoVerify),
        },
      });
      writeAdminStore(adminStore);

      const erp = readErpState();
      const updatedOrder = erp.orders.find((o) => o.orderNo === payload.orderNo);

      return NextResponse.json({
        success: true,
        submission: payload.autoVerify
          ? { ...subRes.submission, verificationStatus: 'approved' }
          : subRes.submission,
        order: updatedOrder,
        messageBn: `${payload.provider.toUpperCase()} TrxID (${payload.trxId}) সফলভাবে ${payload.autoVerify ? 'রেকর্ড ও ভেরিফাই' : 'রেকর্ড'} করা হয়েছে।`,
      });
    }

    if (payload.operation === 'verify_advance') {
      let amountPoisha: number | undefined;
      if (typeof payload.amountTaka === 'number') {
        try {
          amountPoisha = parseTakaStringToPoisha(String(payload.amountTaka));
        } catch {
          return NextResponse.json(
            { success: false, errorBn: 'সঠিক টাকার পরিমাণ দিন (সর্বোচ্চ ২ দশমিক পয়সা)।' },
            { status: 400 }
          );
        }
        if (amountPoisha <= 0) {
          return NextResponse.json(
            { success: false, errorBn: 'সঠিক টাকার পরিমাণ দিন (সর্বোচ্চ ২ দশমিক পয়সা)।' },
            { status: 400 }
          );
        }
      }
      const res = verifyAdvancePayment(ctx, {
        orderNo: payload.orderNo,
        trxId: payload.trxId,
        amountPoisha,
        senderPhone: payload.senderPhone,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'resolve_customer_refund') {
      const res = resolveCustomerRefundRequest(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.operation === 'upsert_manual_courier_parcel') {
      const res = upsertManualCourierParcel(ctx, payload);
      return NextResponse.json(
        {
          ...res,
          courierAccountsSummary:
            res.success && ctx.roleSlug === 'super_admin'
              ? computeManualCourierAccountsSummary()
              : undefined,
        },
        { status: res.success ? 200 : 400 }
      );
    }

    if (payload.operation === 'record_manual_courier_remittance') {
      const res = recordManualCourierRemittance(ctx, payload);
      const autoEscrow = res.success
        ? autoPromoteEligibleEscrowSafe({
            trigger: 'remittance',
            orderNo: payload.orderNo?.trim() || undefined,
          })
        : null;
      return NextResponse.json(
        {
          ...res,
          autoEscrowPromoted: autoEscrow,
          courierAccountsSummary: res.success ? computeManualCourierAccountsSummary() : undefined,
        },
        { status: res.success ? 201 : 400 }
      );
    }

    if (payload.operation === 'upsert_courier_claim') {
      const res = upsertCourierClaim(ctx, payload);
      return NextResponse.json(
        {
          ...res,
          courierAccountsSummary: res.success ? computeManualCourierAccountsSummary() : undefined,
        },
        { status: res.success ? 200 : 400 }
      );
    }

    if (payload.operation === 'record_manual_vendor_ledger') {
      const res = recordManualVendorLedgerEntry(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'direct_vendor_payout') {
      const res = adminDirectVendorSettlement(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 201 : 400 });
    }

    if (payload.operation === 'admin_request_customer_phone_otp') {
      const res = await adminRequestCustomerPhoneEditOtp(ctx, {
        customerId: payload.customerId,
        newPhone: payload.newPhone,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_update_customer_identity') {
      const res = await adminUpdateCustomerIdentityWithOtp(ctx, {
        customerId: payload.customerId,
        fullName: payload.fullName,
        phone: payload.phone,
        email: payload.email,
        otpCode: payload.otpCode,
        skipOtpOverride: payload.skipOtpOverride,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_reset_customer_password') {
      const res = await adminResetCustomerPasswordWithAudit(ctx, {
        customerId: payload.customerId,
        temporaryPassword: payload.temporaryPassword,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_set_customer_status') {
      const res = await adminSetCustomerStatusWithAudit(ctx, {
        customerId: payload.customerId,
        accountStatus: payload.accountStatus,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_disable_customer_2fa') {
      const res = await adminDisableCustomerMfaWithAudit(ctx, {
        customerId: payload.customerId,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_update_return_window_hours') {
      const res = adminUpdateReturnWindowHours(ctx, {
        returnWindowHours: payload.returnWindowHours,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_set_return_window_override') {
      const res = adminSetOrderReturnWindowOverride(ctx, {
        orderNo: payload.orderNo,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_settle_return_refund') {
      const res = adminSettleOrderReturnRefund(ctx, {
        orderNo: payload.orderNo,
        refundAmountPoisha: payload.refundAmountPoisha,
        courierDeductionPoisha: payload.courierDeductionPoisha,
        reasonBn: payload.reasonBn,
        lineReturns: payload.lineReturns,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_moderate_customer_review') {
      const res = adminModerateCustomerReview(ctx, {
        reviewId: payload.reviewId,
        moderationStatus: payload.moderationStatus,
        noteBn: payload.noteBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_upsert_customer_address') {
      const res = adminUpsertCustomerAddressWithAudit(ctx, {
        customerId: payload.customerId,
        customerPublicId: payload.customerPublicId,
        guestPhone: payload.guestPhone,
        address: payload.address,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_delete_customer_address') {
      const res = adminDeleteCustomerAddressWithAudit(ctx, {
        customerId: payload.customerId,
        customerPublicId: payload.customerPublicId,
        guestPhone: payload.guestPhone,
        addressId: payload.addressId,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_upsert_guest_customer_profile') {
      const res = adminUpsertGuestCustomerProfileWithAudit(ctx, {
        currentPhone: payload.currentPhone,
        fullName: payload.fullName,
        phone: payload.phone,
        email: payload.email,
        alternatePhone: payload.alternatePhone,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (payload.operation === 'admin_register_guest_customer') {
      const res = adminPromoteGuestToCustomerWithAudit(ctx, {
        guestPhone: payload.guestPhone,
        fullName: payload.fullName,
        phone: payload.phone,
        email: payload.email,
        temporaryPassword: payload.temporaryPassword,
        reasonBn: payload.reasonBn,
      });
      return NextResponse.json(res, { status: res.statusCode });
    }

    return NextResponse.json(
      { success: false, errorBn: 'অবৈধ অপারেশন।' },
      { status: 400 }
    );
  } catch {
    return NextResponse.json(
      { success: false, errorBn: 'সার্ভারে ত্রুটি ঘটেছে।' },
      { status: 500 }
    );
  }
}

export const GET = backendRoute(handleGET);
export const POST = backendRoute(handlePOST);
