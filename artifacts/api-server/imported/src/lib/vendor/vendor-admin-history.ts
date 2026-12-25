import { readAdminStore } from '../admin/phase4a-service';
import { readPhase4BStore } from '../admin/phase4b-service';
import { readPhase7Store } from '../admin/phase7-service';
import { readErpState } from '../db/repository';

export type VendorHistoryCategory =
  | 'escrow'
  | 'payout'
  | 'ledger'
  | 'remittance'
  | 'stock'
  | 'profile'
  | 'kyc'
  | 'orders'
  | 'support';

type VendorLabel = { id: string; code: string; nameBn: string; nameEn: string | null };

export interface VendorHistoryOrderContext {
  createdAt: string | null;
  deliveredAt: string | null;
  status: string | null;
  paymentStatus: string | null;
  districtNameBn: string | null;
  upazilaNameBn: string | null;
  courierProvider: string | null;
  trackingCode: string | null;
  unitCount: number;
  productNamesBn: string[];
}

export interface VendorHistoryFinancialContext {
  unlockedAmountPoisha: number | null;
  remainingLockedPoisha: number | null;
  releaseType: 'full' | 'partial' | null;
  paymentMethodBn: string | null;
  paymentTrxId: string | null;
  feePoisha: number | null;
  netPaidPoisha: number | null;
  proofUrl: string | null;
  triggerSource: string | null;
}

export interface VendorHistoryOperationContext {
  challanRef: string | null;
  qcAcceptedQty: number | null;
  qcRejectedQty: number | null;
  faultType: string | null;
  restockQuantity: number | null;
  noteBn: string | null;
}

export interface VendorHistoryEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  category: VendorHistoryCategory;
  source: 'audit' | 'ledger';
  vendors: VendorLabel[];
  reference: string | null;
  orderNo: string | null;
  amountPoisha: number | null;
  reason: string | null;
  summaryBn: string | null;
  bucket: string | null;
  orderContext: VendorHistoryOrderContext | null;
  financialContext: VendorHistoryFinancialContext | null;
  operationContext: VendorHistoryOperationContext | null;
}

function getCategory(action: string, targetType: string): VendorHistoryCategory | null {
  if (/ESCROW_EARLY_RELEASE|ESCROW_MATURITY/.test(action)) return 'escrow';
  if (/REMITTANCE/.test(action)) return 'remittance';
  if (/PAYOUT/.test(action)) return 'payout';
  if (/LEDGER|MAKER_CHECKER_EMERGENCY_OVERRIDE/.test(action)) return 'ledger';
  if (/KYC/.test(action)) return 'kyc';
  if (/^VENDOR_SUPPORT_/.test(action)) return 'support';
  if (/^(CONSIGNMENT_|VENDOR_PRICE_PROPOSAL_|SUPPLIER_PRODUCT_OFFER_)/.test(action)) return 'stock';
  if (targetType === 'order') return 'orders';
  return action.startsWith('VENDOR_') ? 'profile' : null;
}

function safeInt(val: unknown): number | null {
  return typeof val === 'number' && Number.isSafeInteger(val) ? val : null;
}

function safeStr(val: unknown): string | null {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

// Used only after the existing admin/vendors route authorizes a Super Admin.
export function getVendorAdminHistory(query: {
  vendorId?: string;
  category?: VendorHistoryCategory;
  q?: string;
  after?: number;
  before?: number;
  page: number;
}) {
  const admin = readAdminStore();
  const phase4 = readPhase4BStore();
  const phase7 = readPhase7Store();
  const erp = readErpState();
  const labels = new Map<string, VendorLabel>(phase4.vendors.map((vendor) => [vendor.vendorId, {
    id: vendor.vendorId,
    code: vendor.vendorCode,
    nameBn: vendor.businessNameBn,
    nameEn: vendor.businessNameEn ?? null,
  }]));
  // Historical ledger rows may still identify a vendor missing from the current directory.
  for (const row of phase4.vendorLedger) {
    if (!labels.has(row.vendorId)) labels.set(row.vendorId, {
      id: row.vendorId, code: row.vendorCode, nameBn: '', nameEn: null,
    });
  }
  const byCode = new Map([...labels.values()].map((vendor) => [vendor.code, vendor.id]));
  const ownerByRef = new Map<string, string>([
    ...phase4.payoutRequests.map((row) => [row.payoutId, row.vendorId] as const),
    ...phase4.vendorLedger.map((row) => [row.id, row.vendorId] as const),
    ...(phase4.kycDocuments ?? []).map((row) => [row.documentId, row.vendorId] as const),
    ...(phase4.supportTickets ?? []).map((row) => [row.ticketId, row.vendorId] as const),
    ...phase7.consignmentLots.flatMap((row) => [[row.lotCode, row.vendorId], [row.lotId, row.vendorId]] as const),
    ...phase7.priceProposals.map((row) => [row.proposalId, row.vendorId] as const),
    ...(phase7.supplierProductOffers ?? []).map((row) => [row.offerId, row.vendorId] as const),
    ...(phase7.ledgerReversals ?? []).map((row) => [row.reversalCode, row.vendorId] as const),
  ]);
  const batchById = new Map(phase7.maturityBatches.map((row) => [row.batchId, row]));
  const orderByNo = new Map(erp.orders.map((row) => [row.orderNo, row]));
  const orderNoById = new Map(erp.orders.map((row) => [row.id, row.orderNo]));
  const vendorsByOrder = new Map<string, Set<string>>();
  const linesByOrderNo = new Map<string, typeof erp.orderLines>();
  for (const line of erp.orderLines) {
    const orderNo = orderNoById.get(line.orderId);
    if (!orderNo) continue;
    const list = linesByOrderNo.get(orderNo) ?? [];
    list.push(line);
    linesByOrderNo.set(orderNo, list);
    if (!line.vendorId) continue;
    const vendors = vendorsByOrder.get(orderNo) ?? new Set<string>();
    vendors.add(line.vendorId);
    vendorsByOrder.set(orderNo, vendors);
  }
  const payoutById = new Map(phase4.payoutRequests.map((row) => [row.payoutId, row]));
  const parcelById = new Map((phase4.manualCourierParcels ?? []).map((row) => [row.parcelId, row]));
  const parcelByOrderNo = new Map(
    (phase4.manualCourierParcels ?? [])
      .filter((row) => row.orderNo)
      .map((row) => [row.orderNo!, row])
  );
  const lotByRef = new Map(
    phase7.consignmentLots.flatMap((row) => [[row.lotCode, row], [row.lotId, row]] as const)
  );
  const returnByOrderNo = new Map(phase4.returnResolutions.map((row) => [row.orderNo, row]));

  const buildOrderContext = (orderNo: string | null, scopedVendorIds: string[]): VendorHistoryOrderContext | null => {
    if (!orderNo) return null;
    const ord = orderByNo.get(orderNo);
    const parcel = parcelByOrderNo.get(orderNo);
    if (!ord && !parcel) return null;
    const allLines = linesByOrderNo.get(orderNo) ?? [];
    const scopedLines = scopedVendorIds.length > 0
      ? allLines.filter((line) => scopedVendorIds.includes(line.vendorId))
      : allLines;
    const lines = scopedLines.length > 0 ? scopedLines : allLines;
    const uniqueNames = Array.from(new Set(lines.map((line) => line.productNameBn).filter(Boolean)));
    return {
      createdAt: ord?.createdAt ?? null,
      deliveredAt: ord?.deliveredAt ?? parcel?.deliveredAt ?? null,
      status: ord?.status ?? parcel?.status ?? null,
      paymentStatus: ord?.paymentStatus ?? null,
      districtNameBn: ord?.districtNameBn ?? parcel?.districtNameBn ?? null,
      upazilaNameBn: ord?.upazilaNameBn ?? parcel?.upazilaNameBn ?? null,
      courierProvider: ord?.courierProvider ?? parcel?.courierProvider ?? null,
      trackingCode: ord?.trackingCode ?? parcel?.trackingCode ?? null,
      unitCount: lines.reduce((sum, line) => sum + line.quantity, 0),
      productNamesBn: uniqueNames.slice(0, 6),
    };
  };

  const entries: VendorHistoryEntry[] = [];
  const search = query.q?.trim().toLowerCase();
  const add = (row: VendorHistoryEntry) => {
    const at = Date.parse(row.at);
    if (!Number.isFinite(at) || (query.after !== undefined && at < query.after) ||
        (query.before !== undefined && at >= query.before) ||
        (query.category && row.category !== query.category) ||
        (query.vendorId && !row.vendors.some((vendor) => vendor.id === query.vendorId))) return;
    if (search) {
      const haystack: Array<string | null | undefined> = [
        row.action,
        row.actor,
        row.reference,
        row.orderNo,
        row.summaryBn,
        row.reason,
        ...row.vendors.flatMap((v) => [v.code, v.nameBn, v.nameEn]),
        ...(row.orderContext?.productNamesBn ?? []),
        row.orderContext?.trackingCode,
        row.orderContext?.districtNameBn,
        row.financialContext?.paymentTrxId,
        row.financialContext?.paymentMethodBn,
        row.operationContext?.challanRef,
        row.operationContext?.noteBn,
      ];
      if (!haystack.some((value) => value?.toLowerCase().includes(search))) return;
    }
    entries.push(row);
  };

  for (const log of admin.auditLogs) {
    const category = getCategory(log.actionCode, log.targetType);
    if (!category) continue;
    const meta = (log.metadata ?? {}) as Record<string, unknown>;
    const lookup = typeof meta.proposalId === 'string' ? meta.proposalId : log.targetId;
    const metaOrderNo = safeStr(meta.orderNo);
    const resolvedOrderNo =
      metaOrderNo ??
      (log.targetType === 'order' && orderByNo.has(log.targetId) ? log.targetId : null) ??
      (orderByNo.has(log.targetId) ? log.targetId : null);

    const direct = typeof meta.vendorId === 'string' ? meta.vendorId : ownerByRef.get(lookup) ??
      byCode.get(typeof meta.vendorCode === 'string' ? meta.vendorCode : log.targetId) ??
      (labels.has(log.targetId) ? log.targetId : undefined);
    const batch = category === 'escrow' ? batchById.get(log.targetId) : undefined;
    const parcel = typeof meta.parcelId === 'string' ? parcelById.get(meta.parcelId) : undefined;
    const orderNoForVendorLookup = resolvedOrderNo ?? parcel?.orderNo ?? null;

    const vendorIds = direct
      ? [direct]
      : batch
      ? batch.affectedVendorCodes.map((code) => byCode.get(code))
      : orderNoForVendorLookup
      ? [...(vendorsByOrder.get(orderNoForVendorLookup) ?? [])]
      : [];

    // Keep store-wide vendor events visible, without guessing ownership of unrelated audit entries.
    if (!vendorIds.some(Boolean) && !/^VENDOR_BULK_|^ESCROW_MATURITY_BATCH_EXECUTED$/.test(log.actionCode)) continue;

    const validVendorIds = vendorIds.filter((id): id is string => Boolean(id && labels.has(id)));
    const early = log.actionCode === 'VENDOR_ESCROW_EARLY_RELEASE';
    const payout = category === 'payout' ? payoutById.get(log.targetId) : undefined;
    const lot = category === 'stock' ? lotByRef.get(log.targetId) : undefined;
    const returnRes = orderNoForVendorLookup ? returnByOrderNo.get(orderNoForVendorLookup) : undefined;

    const releaseTypeRaw = safeStr(meta.releaseType);
    const releaseType = releaseTypeRaw === 'partial' || releaseTypeRaw === 'full' ? releaseTypeRaw : null;
    const unlockedAmountPoisha =
      safeInt(meta.unlockedAmountPoisha) ??
      safeInt(meta.totalPromotedPoisha) ??
      batch?.totalPromotedPoisha ??
      null;
    const remainingLockedPoisha = safeInt(meta.remainingLockedPoisha);
    const financialContext: VendorHistoryFinancialContext | null =
      category === 'escrow' || category === 'payout' || category === 'remittance' || category === 'ledger'
        ? {
            unlockedAmountPoisha: category === 'escrow' ? unlockedAmountPoisha : null,
            remainingLockedPoisha: category === 'escrow' ? remainingLockedPoisha : null,
            releaseType: category === 'escrow' ? releaseType : null,
            paymentMethodBn: payout?.payoutMethodBn ?? safeStr(meta.paymentMethodBn),
            paymentTrxId:
              payout?.paymentTrxId ??
              safeStr(meta.paymentTrxId) ??
              safeStr(meta.settlementRef) ??
              safeStr(meta.proofRef),
            feePoisha:
              payout?.feePoisha ??
              safeInt(meta.courierFeeDeductedPoisha) ??
              safeInt(meta.feePoisha),
            netPaidPoisha:
              payout && payout.status === 'paid'
                ? payout.netPaidPoisha ?? Math.max(0, payout.requestedAmountPoisha - (payout.feePoisha ?? 0))
                : safeInt(meta.netPaidPoisha),
            proofUrl: payout?.proofUrl ?? safeStr(meta.proofUrl),
            triggerSource: safeStr(meta.triggerSource),
          }
        : null;

    const operationContext: VendorHistoryOperationContext | null =
      lot || returnRes || safeStr(meta.challanRef) || safeStr(meta.noteBn)
        ? {
            challanRef: lot?.challanRef ?? safeStr(meta.challanRef),
            qcAcceptedQty: lot?.qcAcceptedQty ?? safeInt(meta.qcAcceptedQty),
            qcRejectedQty: lot?.qcRejectedQty ?? safeInt(meta.qcRejectedQty),
            faultType: returnRes?.faultType ?? safeStr(meta.faultType),
            restockQuantity: returnRes?.restockQuantity ?? safeInt(meta.restockQuantity),
            noteBn: lot?.noteBn ?? returnRes?.noteBn ?? safeStr(meta.noteBn),
          }
        : null;

    const amountPoisha =
      batch?.totalPromotedPoisha ??
      safeInt(meta.totalPromotedPoisha) ??
      safeInt(meta.remittedAmountPoisha) ??
      payout?.requestedAmountPoisha ??
      safeInt(meta.amountPoisha) ??
      null;

    add({
      id: log.id,
      at: log.createdAt,
      actor: log.actorUsername,
      action: log.actionCode,
      category,
      source: 'audit',
      vendors: validVendorIds.map((id) => labels.get(id)!),
      reference: early && orderNoForVendorLookup ? orderNoForVendorLookup : log.targetId,
      orderNo: orderNoForVendorLookup,
      amountPoisha,
      reason: safeStr(meta.reasonBn) ?? (early ? safeStr(meta.reasonBn) : null) ?? payout?.rejectionReasonBn ?? null,
      summaryBn: safeStr(log.summaryBn),
      bucket: safeStr(meta.escrowBucket),
      orderContext: buildOrderContext(orderNoForVendorLookup, validVendorIds),
      financialContext,
      operationContext,
    });
  }

  for (const row of phase4.vendorLedger) {
    const orderNo = row.orderNo ?? null;
    const vendorLabel = labels.get(row.vendorId);
    add({
      id: row.id,
      at: row.createdAt,
      actor: row.recordedByUsername,
      action: row.entryType,
      category: 'ledger',
      source: 'ledger',
      vendors: vendorLabel ? [vendorLabel] : [],
      reference: orderNo ?? row.payoutId ?? row.id,
      orderNo,
      amountPoisha: Number.isSafeInteger(row.amountPoisha) ? row.amountPoisha : null,
      reason: null,
      summaryBn: safeStr(row.descriptionBn),
      bucket: row.escrowBucket ?? null,
      orderContext: buildOrderContext(orderNo, [row.vendorId]),
      financialContext: {
        unlockedAmountPoisha: row.entryType === 'EARNING_MATURED' && row.amountPoisha > 0 ? row.amountPoisha : null,
        remainingLockedPoisha: null,
        releaseType:
          row.entryType === 'EARNING_MATURED'
            ? row.id.startsWith('vle-mat-part-')
              ? 'partial'
              : 'full'
            : null,
        paymentMethodBn: row.paymentMethodBn ?? null,
        paymentTrxId: row.referenceNo ?? null,
        feePoisha: null,
        netPaidPoisha: null,
        proofUrl: row.proofUrl ?? null,
        triggerSource: row.recordedByUsername === 'system_auto_maturity' ? 'system_auto' : null,
      },
      operationContext: row.noteBn
        ? {
            challanRef: null,
            qcAcceptedQty: null,
            qcRejectedQty: null,
            faultType: null,
            restockQuantity: null,
            noteBn: row.noteBn,
          }
        : null,
    });
  }

  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
  const pageSize = 25;
  return {
    vendors: [...labels.values()].sort((a, b) => a.code.localeCompare(b.code)),
    page: query.page,
    pageSize,
    total: entries.length,
    entries: entries.slice((query.page - 1) * pageSize, query.page * pageSize),
  };
}
