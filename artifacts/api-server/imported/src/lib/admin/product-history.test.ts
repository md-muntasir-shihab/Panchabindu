import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActorSecurityContext, SystemRoleSlug } from '../../types/permissions';
import {
  getProductAdminHistory,
  type ProductHistoryStoreOverrides,
} from './product-history-service';

function makeActor(roleSlug: SystemRoleSlug): ActorSecurityContext {
  return {
    userId: `usr-${roleSlug}`,
    username: roleSlug,
    roleSlug,
    vendorId: roleSlug === 'vendor' ? 'vnd-1' : null,
    mustChangePassword: false,
    totpEnrolled: true,
    require2fa: true,
    maxDiscountBp: 0,
    maskCustomerPiiForVendor: true,
  };
}

function buildFixtures(): ProductHistoryStoreOverrides {
  const now = new Date().toISOString();
  const erp = {
    categories: [
      {
        id: 'cat-honey',
        parentId: null,
        slug: 'honey',
        nameBn: 'খাঁটি মধু',
        nameEn: 'Pure Honey',
        descriptionBn: '',
        descriptionEn: '',
        iconName: 'droplet',
        sortOrder: 1,
        isActive: true,
      },
    ],
    products: [
      {
        productId: 'prd-honey-1',
        vendorId: 'vnd-1',
        vendorCode: 'VND-001',
        vendorBusinessName: 'সুন্দরবন এগ্রো',
        categoryId: 'cat-honey',
        slug: 'sundarban-honey',
        nameBn: 'সুন্দরবনের খাঁটি মধু',
        nameEn: 'Sundarban Pure Honey',
        descriptionBn: '',
        descriptionEn: '',
        specs: [],
        variantAxes: ['Weight'],
        images: ['https://example.com/honey.jpg'],
        isFeatured: true,
        isFreeDelivery: false,
        requiresAdvanceCourierCharge: false,
        lowStockThreshold: 5,
        leadTimeDays: 2,
        commissionOverrideBp: null,
        totalSoldCount: 2,
        totalReturnedCount: 0,
        ratingAvgBp: 500,
        reviewCount: 1,
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: now,
        variants: [
          {
            variantId: 'var-500g',
            productId: 'prd-honey-1',
            internalVendorSku: 'SECRET-VND-SKU-500',
            publicSku: 'BG-HNY-500',
            titleBn: '৫০০ গ্রাম জার',
            titleEn: '500g Jar',
            attributes: { Weight: '500g' },
            imageUrl: null,
            supplierCostPoisha: 40_000,
            supplierProfitPoisha: 10_000,
            supplierPayablePoisha: 50_000,
            platformMarginPoisha: 20_000,
            salePricePoisha: 70_000,
            compareAtPricePoisha: 80_000,
            weightGrams: 550,
            stockOnHand: 12,
            stockReserved: 2,
            stockInTransit: 1,
            stockDamaged: 1,
            stockAvailable: 10,
          },
        ],
      },
    ],
    orders: [
      {
        id: 'ord-id-1',
        orderNo: 'BG-2026-1001',
        customerName: 'করিম মিয়া',
        customerPhone: '01711000001',
        districtId: 47,
        districtNameBn: 'ঢাকা',
        districtNameEn: 'Dhaka',
        upazilaId: 1,
        upazilaNameBn: 'ধানমন্ডি',
        streetAddress: 'Road 4',
        landmark: '',
        addressQualityScore: 95,
        addressFlags: [],
        source: 'website',
        status: 'delivered',
        deliveryMethod: 'courier',
        courierProvider: 'pathao',
        consignmentId: 'CN-1001',
        trackingCode: 'TRK-1001',
        subtotalPoisha: 140_000,
        discountPoisha: 10_000,
        deliveryChargePoisha: 7_000,
        totalPayablePoisha: 137_000,
        advancePaidPoisha: 0,
        codCollectablePoisha: 137_000,
        paymentMethod: 'cod',
        paymentStatus: 'paid',
        manualPaymentTrxId: null,
        riskScore: 10,
        isAdvanceMandatory: false,
        isDuplicateFlagged: false,
        nextBestAction: 'COMPLETED',
        printCount: 1,
        deliveredAt: now,
        createdAt: now,
      },
    ],
    orderLines: [
      {
        orderId: 'ord-id-1',
        productId: 'prd-honey-1',
        variantId: 'var-500g',
        vendorId: 'vnd-1',
        productNameBn: 'সুন্দরবনের খাঁটি মধু',
        variantTitleBn: '৫০০ গ্রাম জার',
        publicSku: 'BG-HNY-500',
        internalVendorSku: 'SECRET-VND-SKU-500',
        quantity: 2,
        weightGrams: 550,
        snapSupplierCostPoisha: 40_000,
        snapSupplierProfitPoisha: 10_000,
        snapSupplierPayablePoisha: 50_000,
        snapPlatformMarginPoisha: 20_000,
        snapUnitSalePricePoisha: 70_000,
        lineSubtotalPoisha: 140_000,
        lineDiscountPoisha: 10_000,
        lineNetPlatformMarginPoisha: 30_000,
        itemStatus: 'delivered',
        deliveredAt: now,
        returnedQty: 0,
      },
    ],
    reviews: [
      {
        id: 'rev-1',
        productId: 'prd-honey-1',
        customerName: 'করিম মিয়া',
        rating: 5,
        comment: 'খুব ভালো মানের মধু!',
        evidenceImageUrls: ['javascript:alert(1)'],
        moderationStatus: 'approved',
        isVerifiedPurchase: true,
        purchaseOrderNo: 'BG-2026-1001',
        purchasePublicSku: 'BG-HNY-500',
        createdAt: now,
      },
    ],
  } as unknown as ProductHistoryStoreOverrides['erp'];

  const p3 = {
    stockMovements: [
      {
        movementId: 'mv-1',
        variantId: 'var-500g',
        publicSku: 'BG-HNY-500',
        productId: 'prd-honey-1',
        vendorId: 'vnd-1',
        warehouseCode: 'WH-DAC-CENTRAL',
        binLocationCode: 'A1',
        eventType: 'CONSIGNMENT_QC_IN',
        onHandDelta: 15,
        reservedDelta: 0,
        inTransitDelta: 0,
        damagedDelta: 0,
        balanceOnHandAfter: 15,
        balanceReservedAfter: 0,
        balanceInTransitAfter: 0,
        balanceDamagedAfter: 0,
        balanceAvailableAfter: 15,
        referenceOrderNo: null,
        referenceLotOrReturnCode: 'LOT-2026-01',
        reasonBn: 'QC অনুমোদিত কনসাইনমেন্ট গ্রহণ',
        actorUsername: 'super_admin',
        createdAt: now,
      },
    ],
    returnInspections: [
      {
        inspectionId: 'insp-1',
        returnCaseCode: 'RET-001',
        orderNo: 'BG-2026-1001',
        groupCode: null,
        variantId: 'var-500g',
        publicSku: 'BG-HNY-500',
        vendorId: 'vnd-1',
        requestedQty: 1,
        inspectedDecision: 'QUARANTINE_DAMAGED',
        faultType: 'courier_damage',
        restockedQty: 0,
        damagedQuarantinedQty: 1,
        rejectedQty: 0,
        vendorDebitPoisha: 0,
        platformLossPoisha: 5_000,
        courierClaimPoisha: 50_000,
        customerRefundPoisha: 70_000,
        inspectorUsername: 'packaging_manager',
        inspectionNoteBn: 'জার ভেঙে গেছে',
        createdAt: now,
      },
    ],
  } as unknown as ProductHistoryStoreOverrides['p3'];

  const p4b = {
    vendors: [
      {
        vendorId: 'vnd-1',
        vendorCode: 'VND-001',
        businessNameBn: 'সুন্দরবন এগ্রো',
        businessNameEn: 'Sundarban Agro',
        ownerNameBn: 'রহিম',
        contactPhone: '01811000001',
        escrowHoldDaysOverride: null,
        payoutMethodBn: 'bKash',
        payoutAccountNo: '01811000001',
        status: 'active',
        onboardingAnswers15: {},
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    vendorLedger: [
      {
        id: 'vl-1',
        vendorId: 'vnd-1',
        vendorCode: 'VND-001',
        orderNo: 'BG-2026-1001',
        entryType: 'EARNING_LOCKED',
        escrowBucket: 'locked',
        amountPoisha: 100_000,
        descriptionBn: 'ডেলিভারি লকড আর্নিং',
        recordedByUsername: 'super_admin',
        createdAt: now,
      },
    ],
    returnResolutions: [],
    courierClaims: [
      {
        claimId: 'CLM-01',
        orderNo: 'BG-2026-1001',
        consignmentId: 'CN-1001',
        courierProvider: 'pathao',
        claimAmountPoisha: 50_000,
        reasonBn: 'ডেলিভারিতে ভেঙে গেছে',
        proofUrl: 'https://example.com/claim.jpg',
        status: 'open',
        createdAt: now,
      },
    ],
  } as unknown as ProductHistoryStoreOverrides['p4b'];

  const p7 = {
    consignmentLots: [
      {
        lotId: 'lot-1',
        lotCode: 'LOT-2026-01',
        vendorId: 'vnd-1',
        vendorCode: 'VND-001',
        vendorNameBn: 'সুন্দরবন এগ্রো',
        productId: 'prd-honey-1',
        variantId: 'var-500g',
        productNameBn: 'সুন্দরবনের খাঁটি মধু',
        variantTitleBn: '৫০০ গ্রাম জার',
        publicSku: 'BG-HNY-500',
        dispatchedQty: 15,
        qcAcceptedQty: 15,
        qcRejectedQty: 0,
        unitSupplierCostPoisha: 40_000,
        challanRef: 'CH-100',
        status: 'approved_stocked',
        noteBn: 'ভালো কন্ডিশন',
        qcProofUrl: 'https://example.com/lot-qc.jpg',
        reviewedByUsername: 'super_admin',
        createdAt: now,
        reviewedAt: now,
      },
    ],
    priceProposals: [
      {
        proposalId: 'PRQ-01',
        vendorId: 'vnd-1',
        vendorCode: 'VND-001',
        vendorNameBn: 'সুন্দরবন এগ্রো',
        productId: 'prd-honey-1',
        variantId: 'var-500g',
        productNameBn: 'সুন্দরবনের খাঁটি মধু',
        publicSku: 'BG-HNY-500',
        currentSupplierCostPoisha: 40_000,
        currentSalePricePoisha: 70_000,
        proposedSupplierCostPoisha: 42_000,
        proposedSalePricePoisha: 75_000,
        proposedCommissionBp: 2000,
        projectedPlatformMarginPoisha: 22_000,
        reasonBn: 'মৌসুমি দাম বৃদ্ধি',
        status: 'pending_review',
        reviewedByUsername: null,
        createdAt: now,
        reviewedAt: null,
      },
    ],
    flashCampaigns: [
      {
        campaignId: 'fls-1',
        campaignCode: 'FLASH-01',
        titleBn: 'শীতকালীন ফ্ল্যাশ',
        productId: 'prd-honey-1',
        variantId: 'var-500g',
        productNameBn: 'সুন্দরবনের খাঁটি মধু',
        publicSku: 'BG-HNY-500',
        regularSalePricePoisha: 70_000,
        supplierPayablePoisha: 50_000,
        regularPlatformMarginPoisha: 20_000,
        flashDiscountPoisha: 5_000,
        flashSalePricePoisha: 65_000,
        remainingPlatformMarginPoisha: 15_000,
        maxUnitsQuota: 20,
        soldUnitsCount: 3,
        isActive: true,
        createdByUsername: 'super_admin',
        createdAt: now,
      },
    ],
    supplierProductOffers: [],
  } as unknown as ProductHistoryStoreOverrides['p7'];

  const adminStore = {
    auditLogs: [
      {
        id: 'aud-1',
        actorUserId: 'usr-super_admin',
        actorUsername: 'super_admin',
        actorRole: 'super_admin',
        actionCode: 'PRODUCT_UPDATED',
        targetType: 'product',
        targetId: 'prd-honey-1',
        summaryBn: 'প্রোডাক্টের স্টক ও দাম আপডেট করা হয়েছে',
        metadata: {
          productId: 'prd-honey-1',
          supplierCostPoisha: 40_000,
          publicSku: 'BG-HNY-500',
        },
        createdAt: now,
      },
    ],
  } as unknown as ProductHistoryStoreOverrides['adminStore'];

  return { erp, p3, p4b, p7, adminStore };
}

test('denies unauthenticated, vendor, and unauthorized callers with 403', () => {
  const fixtures = buildFixtures();
  const anon = getProductAdminHistory(null, { productId: 'prd-honey-1' }, fixtures);
  assert.equal(anon.ok, false);
  if (!anon.ok) assert.equal(anon.status, 403);

  const vendorRes = getProductAdminHistory(makeActor('vendor'), { productId: 'prd-honey-1' }, fixtures);
  assert.equal(vendorRes.ok, false);
  if (!vendorRes.ok) assert.equal(vendorRes.status, 403);
});

test('returns 400 on missing productId and 404 on unknown product', () => {
  const fixtures = buildFixtures();
  const empty = getProductAdminHistory(makeActor('super_admin'), { productId: '   ' }, fixtures);
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.status, 400);

  const missing = getProductAdminHistory(makeActor('super_admin'), { productId: 'prd-unknown' }, fixtures);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.status, 404);
});

test('super_admin receives complete A-to-Z history, exact poisha financials, safe URLs, and deep-link navigation targets', () => {
  const fixtures = buildFixtures();
  const res = getProductAdminHistory(makeActor('super_admin'), { productId: 'prd-honey-1' }, fixtures);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const h = res.data;
  assert.equal(h.canViewFinancials, true);
  assert.ok(h.financials !== null);

  // Financial math verification (exact integer poisha)
  assert.equal(h.financials!.deliveredGrossSalesPoisha, 140_000);
  assert.equal(h.financials!.deliveredDiscountPoisha, 10_000);
  assert.equal(h.financials!.deliveredNetSalesPoisha, 130_000);
  assert.equal(h.financials!.deliveredSupplierPayablePoisha, 100_000);
  assert.equal(h.financials!.deliveredNetPlatformMarginPoisha, 30_000);
  assert.equal(h.financials!.stockValuationAtCostPoisha, 12 * 40_000);
  assert.equal(h.financials!.stockValuationAtSalePoisha, 12 * 70_000);
  assert.equal(h.financials!.consignmentApprovedUnitsTotal, 15);
  assert.equal(h.financials!.consignmentApprovedCostPoisha, 15 * 40_000);
  assert.equal(h.financials!.linkedOrdersEscrowLockedPoisha, 100_000);

  // All 7 categories populated
  assert.equal(h.countsByCategory.orders, 1);
  assert.equal(h.countsByCategory.stock, 1);
  assert.equal(h.countsByCategory.consignment, 1);
  assert.equal(h.countsByCategory.returns, 2); // 1 inspection + 1 courier claim
  assert.equal(h.countsByCategory.pricing, 2); // 1 proposal + 1 flash campaign
  assert.equal(h.countsByCategory.reviews, 1);
  assert.equal(h.countsByCategory.audit, 2); // 1 audit log + 1 catalog creation milestone

  // Deep-link navigation targets check
  const orderEv = h.timeline.find((e) => e.category === 'orders');
  assert.deepEqual(orderEv?.navigationTarget, {
    kind: 'order_record',
    orderNo: 'BG-2026-1001',
    focusTab: 'top',
  });

  const lotEv = h.timeline.find((e) => e.category === 'consignment');
  assert.deepEqual(lotEv?.navigationTarget, {
    kind: 'vendor_approvals',
    filter: 'lots',
    focusScope: 'lot',
    focusId: 'lot-1',
  });

  const proposalEv = h.timeline.find((e) => e.eventCode === 'PRICE_PROPOSAL_PENDING_REVIEW');
  assert.deepEqual(proposalEv?.navigationTarget, {
    kind: 'vendor_approvals',
    filter: 'proposals',
    focusScope: 'proposal',
    focusId: 'PRQ-01',
  });

  const reviewEv = h.timeline.find((e) => e.category === 'reviews');
  assert.deepEqual(reviewEv?.navigationTarget, {
    kind: 'studio_reviews',
    productId: 'prd-honey-1',
    reviewId: 'rev-1',
  });
  // Unsafe javascript: proof URL must be blocked
  assert.equal(reviewEv?.proofUrl, null);
});

test('non-super_admin staff (marketing_manager) receives zero cost, margin, payable, or internalVendorSku leakage', () => {
  const fixtures = buildFixtures();
  const res = getProductAdminHistory(
    makeActor('marketing_manager'),
    { productId: 'prd-honey-1' },
    fixtures
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const h = res.data;
  assert.equal(h.canViewFinancials, false);
  assert.equal(h.financials, null);

  // Variant confidential fields strictly omitted
  const v = h.variants[0]!;
  assert.equal('internalVendorSku' in v, false);
  assert.equal('supplierCostPoisha' in v, false);
  assert.equal('supplierProfitPoisha' in v, false);
  assert.equal('supplierPayablePoisha' in v, false);
  assert.equal('platformMarginPoisha' in v, false);
  assert.equal('deliveredNetMarginPoisha' in v, false);

  // Serialized payload must NEVER contain the secret vendor SKU or sensitive audit metadata key
  const serialized = JSON.stringify(h);
  assert.equal(serialized.includes('SECRET-VND-SKU-500'), false);
  assert.equal(serialized.includes('supplierCostPoisha'), false);

  // Timeline secondary margin/loss amounts must be null for non-super_admin
  for (const ev of h.timeline) {
    assert.equal(ev.secondaryAmountPoisha, null);
  }
});

test('product history nets partial/full locked unlock and hold-period return reversal without double counting', () => {
  const fixtures = buildFixtures();
  const now = '2026-04-12T10:00:00.000Z';
  const ledger = fixtures.p4b!.vendorLedger as unknown as Array<Record<string, unknown>>;
  // Start: 100,000 locked (from fixture vl-1).
  // Partial unlock of 40,000: MANUAL_ADJUSTMENT -40,000 (locked) + EARNING_MATURED +40,000 (available).
  // Hold-period return reversal of 15,000: HOLD_PERIOD_RETURN_REVERSAL -15,000 (locked).
  ledger.push(
    {
      id: 'vl-2',
      vendorId: 'vnd-1',
      vendorCode: 'VND-001',
      orderNo: 'BG-2026-1001',
      entryType: 'MANUAL_ADJUSTMENT',
      escrowBucket: 'locked',
      amountPoisha: -40_000,
      descriptionBn: 'আংশিক আনলক ডেবিট',
      recordedByUsername: 'super_admin',
      createdAt: now,
    },
    {
      id: 'vl-3',
      vendorId: 'vnd-1',
      vendorCode: 'VND-001',
      orderNo: 'BG-2026-1001',
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: 40_000,
      descriptionBn: 'আংশিক আনলক ক্রেডিট',
      recordedByUsername: 'super_admin',
      createdAt: now,
    },
    {
      id: 'vl-4',
      vendorId: 'vnd-1',
      vendorCode: 'VND-001',
      orderNo: 'BG-2026-1001',
      entryType: 'HOLD_PERIOD_RETURN_REVERSAL',
      escrowBucket: 'locked',
      amountPoisha: -15_000,
      descriptionBn: 'হোল্ড পিরিয়ড রিটার্ন রিভার্সাল',
      recordedByUsername: 'super_admin',
      createdAt: now,
    },
  );

  const res = getProductAdminHistory(
    makeActor('super_admin'),
    { productId: 'prd-honey-1' },
    fixtures,
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const fin = res.data.financials!;
  // Net locked = 100,000 - 40,000 - 15,000 = 45,000 (not 100,000!)
  assert.equal(fin.linkedOrdersEscrowLockedPoisha, 45_000);
  assert.equal(fin.linkedOrdersEscrowAvailablePoisha, 40_000);
  assert.equal(fin.linkedOrdersEscrowReversedPoisha, 15_000);
});
