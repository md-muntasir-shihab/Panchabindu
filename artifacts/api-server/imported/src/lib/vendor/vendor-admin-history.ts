import { readAdminStore } from '../admin/phase4a-service';
import { readPhase4BStore } from '../admin/phase4b-service';
import { readPhase7Store } from '../admin/phase7-service';
import { readErpState } from '../db/repository';

type Category = 'escrow' | 'payout' | 'ledger' | 'stock' | 'profile' | 'kyc' | 'orders' | 'support';
type VendorLabel = { id: string; code: string; nameBn: string; nameEn: string | null };
type HistoryEntry = {
  id: string;
  at: string;
  actor: string;
  action: string;
  category: Category;
  source: 'audit' | 'ledger';
  vendors: VendorLabel[];
  reference: string | null;
  amountPoisha: number | null;
  reason: string | null;
  bucket: string | null;
};

function getCategory(action: string, targetType: string): Category | null {
  if (/ESCROW_EARLY_RELEASE|ESCROW_MATURITY/.test(action)) return 'escrow';
  if (/PAYOUT/.test(action)) return 'payout';
  if (/LEDGER|MAKER_CHECKER_EMERGENCY_OVERRIDE/.test(action)) return 'ledger';
  if (/KYC/.test(action)) return 'kyc';
  if (/^VENDOR_SUPPORT_/.test(action)) return 'support';
  if (/^(CONSIGNMENT_|VENDOR_PRICE_PROPOSAL_|SUPPLIER_PRODUCT_OFFER_)/.test(action)) return 'stock';
  if (targetType === 'order') return 'orders';
  return action.startsWith('VENDOR_') ? 'profile' : null;
}

// Used only after the existing admin/vendors route authorizes a Super Admin.
export function getVendorAdminHistory(query: {
  vendorId?: string;
  category?: Category;
  q?: string;
  after?: number;
  before?: number;
  page: number;
}) {
  const admin = readAdminStore();
  const phase4 = readPhase4BStore();
  const phase7 = readPhase7Store();
  const erp = readErpState();
  const labels = new Map<string, VendorLabel>(phase4.vendors.map(vendor => [vendor.vendorId, {
    id: vendor.vendorId, code: vendor.vendorCode, nameBn: vendor.businessNameBn,
    nameEn: vendor.businessNameEn ?? null,
  }]));
  // Historical ledger rows may still identify a vendor missing from the current directory.
  for (const row of phase4.vendorLedger) {
    if (!labels.has(row.vendorId)) labels.set(row.vendorId, {
      id: row.vendorId, code: row.vendorCode, nameBn: '', nameEn: null,
    });
  }
  const byCode = new Map([...labels.values()].map(vendor => [vendor.code, vendor.id]));
  const ownerByRef = new Map<string, string>([
    ...phase4.payoutRequests.map(row => [row.payoutId, row.vendorId] as const),
    ...phase4.vendorLedger.map(row => [row.id, row.vendorId] as const),
    ...(phase4.kycDocuments ?? []).map(row => [row.documentId, row.vendorId] as const),
    ...(phase4.supportTickets ?? []).map(row => [row.ticketId, row.vendorId] as const),
    ...phase7.consignmentLots.flatMap(row => [[row.lotCode, row.vendorId], [row.lotId, row.vendorId]] as const),
    ...phase7.priceProposals.map(row => [row.proposalId, row.vendorId] as const),
    ...(phase7.supplierProductOffers ?? []).map(row => [row.offerId, row.vendorId] as const),
    ...(phase7.ledgerReversals ?? []).map(row => [row.reversalCode, row.vendorId] as const),
  ]);
  const batchById = new Map(phase7.maturityBatches.map(row => [row.batchId, row]));
  const orderNoById = new Map(erp.orders.map(row => [row.id, row.orderNo]));
  const vendorsByOrder = new Map<string, Set<string>>();
  for (const line of erp.orderLines) {
    const orderNo = orderNoById.get(line.orderId);
    if (!orderNo || !line.vendorId) continue;
    const vendors = vendorsByOrder.get(orderNo) ?? new Set<string>();
    vendors.add(line.vendorId);
    vendorsByOrder.set(orderNo, vendors);
  }
  const payoutById = new Map(phase4.payoutRequests.map(row => [row.payoutId, row]));
  const entries: HistoryEntry[] = [];
  const search = query.q?.trim().toLowerCase();
  const add = (row: HistoryEntry) => {
    const at = Date.parse(row.at);
    if (!Number.isFinite(at) || (query.after !== undefined && at < query.after) ||
        (query.before !== undefined && at >= query.before) ||
        (query.category && row.category !== query.category) ||
        (query.vendorId && !row.vendors.some(vendor => vendor.id === query.vendorId))) return;
    if (search && ![row.action, row.actor, row.reference, ...row.vendors.flatMap(v => [v.code, v.nameBn, v.nameEn])]
      .some(value => value?.toLowerCase().includes(search))) return;
    entries.push(row);
  };
  for (const log of admin.auditLogs) {
    const category = getCategory(log.actionCode, log.targetType);
    if (!category) continue;
    const meta = log.metadata ?? {};
    const lookup = typeof meta.proposalId === 'string' ? meta.proposalId : log.targetId;
    const direct = typeof meta.vendorId === 'string' ? meta.vendorId : ownerByRef.get(lookup) ??
      byCode.get(typeof meta.vendorCode === 'string' ? meta.vendorCode : log.targetId) ??
      (labels.has(log.targetId) ? log.targetId : undefined);
    const batch = category === 'escrow' ? batchById.get(log.targetId) : undefined;
    const vendorIds = direct ? [direct] : batch ? batch.affectedVendorCodes.map(code => byCode.get(code)) :
      log.targetType === 'order' ? [...(vendorsByOrder.get(log.targetId) ?? [])] : [];
    // Keep store-wide vendor events visible, without guessing ownership of unrelated audit entries.
    if (!vendorIds.some(Boolean) && !/^VENDOR_BULK_|^ESCROW_MATURITY_BATCH_EXECUTED$/.test(log.actionCode)) continue;
    const early = log.actionCode === 'VENDOR_ESCROW_EARLY_RELEASE';
    const payout = category === 'payout' ? payoutById.get(log.targetId) : undefined;
    add({
      id: log.id, at: log.createdAt, actor: log.actorUsername, action: log.actionCode,
      category, source: 'audit', vendors: vendorIds.flatMap(id => id && labels.has(id) ? [labels.get(id)!] : []),
      reference: early && typeof meta.orderNo === 'string' ? meta.orderNo : log.targetId,
      amountPoisha: batch?.totalPromotedPoisha ?? (early && typeof meta.totalPromotedPoisha === 'number' &&
        Number.isSafeInteger(meta.totalPromotedPoisha) ? meta.totalPromotedPoisha : payout?.requestedAmountPoisha ?? null),
      reason: early && typeof meta.reasonBn === 'string' ? meta.reasonBn : null,
      bucket: null,
    });
  }
  for (const row of phase4.vendorLedger) {
    add({
      id: row.id, at: row.createdAt, actor: row.recordedByUsername, action: row.entryType,
      category: 'ledger', source: 'ledger', vendors: [labels.get(row.vendorId)!],
      reference: row.orderNo ?? row.payoutId ?? row.id,
      amountPoisha: Number.isSafeInteger(row.amountPoisha) ? row.amountPoisha : null, reason: null,
      bucket: row.escrowBucket ?? null,
    });
  }
  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
  const pageSize = 25;
  return {
    vendors: [...labels.values()].sort((a, b) => a.code.localeCompare(b.code)),
    page: query.page, pageSize, total: entries.length,
    entries: entries.slice((query.page - 1) * pageSize, query.page * pageSize),
  };
}
