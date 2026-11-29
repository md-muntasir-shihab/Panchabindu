// src/lib/vendor/vendor-commission-service.ts
// Server-side loaders for the per-product vendor commission ledger.
//
// The maths lives in vendor-commission-core.ts (pure). This file only maps the
// persisted records into that core and hands the result to the two surfaces:
//   - the vendor panel  → getVendorCommissionHistory(vendorId)  (own data only)
//   - the admin panel   → getAdminVendorCommissionHistory()      (every vendor)
//
// Nothing here reads or forwards platform profit; commission is expressed as
// "what the platform kept on this line", which the vendor already sees on the
// invoice.

import { readErpState } from '../db/repository';
import { readPhase4BStore } from '../admin/phase4b-service';
import {
  buildCommissionHistory,
  type CommissionHistoryFilters,
  type CommissionHistorySource,
  type VendorCommissionHistoryDTO,
} from './vendor-commission-core';

export interface AdminVendorCommissionRowDTO {
  vendorId: string;
  vendorCode: string;
  businessNameBn: string;
  status: string;
  /** The rate this vendor is on today (override, else the global default). */
  commissionBp: number;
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

interface CommissionData {
  source: CommissionHistorySource;
  vendors: Array<{
    vendorId: string;
    vendorCode: string;
    businessNameBn: string;
    status: string;
    commissionBp: number;
  }>;
  globalDefaultCommissionBp: number;
}

function loadCommissionData(): CommissionData {
  const erp = readErpState();
  const p4b = readPhase4BStore();
  const globalDefaultCommissionBp = erp.siteSettings.globalDefaultCommissionBp ?? 0;

  const source: CommissionHistorySource = {
    orders: erp.orders.map((order) => ({
      id: order.id,
      orderNo: order.orderNo,
      status: order.status,
      paymentStatus: order.paymentStatus,
      createdAt: order.createdAt,
    })),
    orderLines: erp.orderLines.map((line) => ({
      orderId: line.orderId,
      productId: line.productId,
      variantId: line.variantId,
      vendorId: line.vendorId,
      productNameBn: line.productNameBn,
      productNameEn: line.productNameEn,
      variantTitleBn: line.variantTitleBn,
      variantTitleEn: line.variantTitleEn,
      publicSku: line.publicSku,
      quantity: line.quantity,
      snapSupplierCostPoisha: line.snapSupplierCostPoisha,
      snapSupplierPayablePoisha: line.snapSupplierPayablePoisha,
      snapPlatformMarginPoisha: line.snapPlatformMarginPoisha,
      snapUnitSalePricePoisha: line.snapUnitSalePricePoisha,
      lineSubtotalPoisha: line.lineSubtotalPoisha,
      lineDiscountPoisha: line.lineDiscountPoisha,
      lineNetPlatformMarginPoisha: line.lineNetPlatformMarginPoisha,
    })),
    ledgerEntries: p4b.vendorLedger.map((entry) => ({
      id: entry.id,
      vendorId: entry.vendorId,
      orderNo: entry.orderNo,
      entryType: entry.entryType,
      escrowBucket: entry.escrowBucket,
      amountPoisha: entry.amountPoisha,
      createdAt: entry.createdAt,
      deliveredAt: entry.deliveredAt ?? null,
      maturesAt: entry.maturesAt ?? null,
    })),
    payouts: p4b.payoutRequests.map((payout) => ({
      payoutId: payout.payoutId,
      vendorId: payout.vendorId,
      status: payout.status,
      requestedAmountPoisha: payout.requestedAmountPoisha,
      requestedAt: payout.requestedAt,
      resolvedAt: payout.resolvedAt,
      paymentTrxId: payout.paymentTrxId,
    })),
    returns: (p4b.returnResolutions ?? []).map((row) => ({
      returnId: row.returnId,
      vendorId: row.vendorId,
      orderNo: row.orderNo,
      faultType: row.faultType,
      quantity: row.quantity,
      vendorDebitPoisha: row.vendorDebitPoisha,
      createdAt: row.createdAt,
    })),
  };

  const vendors = p4b.vendors.map((profile) => ({
    vendorId: profile.vendorId,
    vendorCode: profile.vendorCode,
    businessNameBn: profile.businessNameBn,
    status: profile.status,
    commissionBp: profile.defaultCommissionBp ?? globalDefaultCommissionBp,
  }));

  return { source, vendors, globalDefaultCommissionBp };
}

/**
 * Vendor-facing history. `vendorId` is fixed by the caller's session, never by
 * the request, and the tenant key is stripped from every row.
 */
export function getVendorCommissionHistory(
  vendorId: string,
  filters: CommissionHistoryFilters = {},
  nowIso: string = new Date().toISOString()
): VendorCommissionHistoryDTO {
  const { source } = loadCommissionData();
  return buildCommissionHistory(source, {
    vendorId,
    filters,
    generatedAt: nowIso,
    includeVendorId: false,
  });
}

/** Admin-facing history: every vendor's lines, plus a per-vendor roll-up. */
export function getAdminVendorCommissionHistory(
  filters: CommissionHistoryFilters & { vendorId?: string | null } = {},
  nowIso: string = new Date().toISOString()
): AdminVendorCommissionHistoryDTO {
  const { source, vendors, globalDefaultCommissionBp } = loadCommissionData();
  const { vendorId, ...lineFilters } = filters;

  const history = buildCommissionHistory(source, {
    vendorId: vendorId || null,
    filters: lineFilters,
    generatedAt: nowIso,
    includeVendorId: true,
  });

  const rows: AdminVendorCommissionRowDTO[] = vendors
    .filter((vendor) => !vendorId || vendor.vendorId === vendorId)
    .map((vendor) => {
      // Totals cover every match regardless of the row cap, so asking the core for
      // a single row per vendor keeps the roll-up exact without shipping payload.
      const perVendor = buildCommissionHistory(source, {
        vendorId: vendor.vendorId,
        filters: { ...lineFilters, limit: 1 },
        generatedAt: nowIso,
        includeVendorId: true,
      });
      return {
        vendorId: vendor.vendorId,
        vendorCode: vendor.vendorCode,
        businessNameBn: vendor.businessNameBn,
        status: vendor.status,
        commissionBp: vendor.commissionBp,
        entries: perVendor.totals.entries,
        units: perVendor.totals.units,
        netSalePoisha: perVendor.totals.netSalePoisha,
        commissionPoisha: perVendor.totals.commissionPoisha,
        effectiveCommissionBp: perVendor.totals.effectiveCommissionBp,
        payablePoisha: perVendor.totals.payablePoisha,
        settledPoisha: perVendor.totals.settledPoisha,
        unsettledPoisha: perVendor.totals.unsettledPoisha,
        returnDebitPoisha: perVendor.totals.returnDebitPoisha,
        lastOrderAt: perVendor.totals.lastOrderAt,
      };
    });

  return {
    ...history,
    vendors: rows.sort(
      (a, b) => b.commissionPoisha - a.commissionPoisha || a.vendorCode.localeCompare(b.vendorCode)
    ),
    globalDefaultCommissionBp,
  };
}
