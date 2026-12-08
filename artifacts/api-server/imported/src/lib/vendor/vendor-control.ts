// src/lib/vendor/vendor-control.ts
// Admin-controlled vendor capability & visibility registry.
// Stored inside the existing phase-4B vendor document (erp-phase4b-store.json)
// so the runtime persistence contract keeps its fixed set of documents.
//
// Every vendor-facing mutation checks a capability flag here first, and every
// vendor-facing workspace read applies visibility flags server-side before
// serializing DTOs so hidden sections never reach the browser network payload.

import { readPhase4BStore, writePhase4BStore } from '../admin/phase4b-service';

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
  /** 0 = unlimited active products. */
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

export const DEFAULT_VENDOR_CAPABILITIES: VendorCapabilityFlags = {
  canCreateProduct: false,
  canEditProduct: false,
  canChangeProductStatus: false,
  canSubmitConsignmentLot: false,
  canSubmitPriceProposal: false,
  canRequestPayout: true,
  canEditProfile: false,
  canEditPayoutProfile: false,
  canSubmitOnboardingAnswers: false,
  maxActiveProducts: 0,
};

export const DEFAULT_VENDOR_VISIBILITY: VendorVisibilityFlags = {
  canViewOrders: true,
  canViewReturns: true,
  canViewEarningsLedger: true,
  canViewCommissionDetails: true,
  canViewPayoutHistory: true,
  canViewStockHistory: true,
  canViewApprovedReviews: true,
  canViewPerformanceScorecard: true,
};

export type VendorCapabilityKey = keyof VendorCapabilityFlags;
export type VendorVisibilityKey = keyof VendorVisibilityFlags;
type BooleanCapabilityKey = Exclude<VendorCapabilityKey, 'maxActiveProducts'>;

export const VENDOR_CAPABILITY_LABELS: Array<{
  key: VendorCapabilityKey;
  labelBn: string;
  labelEn: string;
  hintBn: string;
  hintEn: string;
}> = [
  {
    key: 'canCreateProduct',
    labelBn: 'নতুন পণ্য তৈরি',
    labelEn: 'Create new products',
    hintBn: 'ভেন্ডর নিজে নতুন প্রোডাক্ট ও ভ্যারিয়েন্ট যোগ করতে পারবে।',
    hintEn: 'Vendor may add new products and variants.',
  },
  {
    key: 'canEditProduct',
    labelBn: 'নিজের পণ্য সম্পাদনা',
    labelEn: 'Edit own products',
    hintBn: 'নাম, ছবি, বিবরণ ও স্পেক পরিবর্তন করতে পারবে (মূল্য শুধু প্রস্তাবের মাধ্যমে)।',
    hintEn: 'May change name, images, description and specs (prices go through proposals).',
  },
  {
    key: 'canChangeProductStatus',
    labelBn: 'পণ্য ড্রাফট/লাইভ করা',
    labelEn: 'Publish or unpublish products',
    hintBn: 'নিজের পণ্য ড্রাফট বা লাইভ করতে পারবে (ডিলিট কেবল সুপার অ্যাডমিন)।',
    hintEn: 'May draft or publish own products (deletion stays super-admin only).',
  },
  {
    key: 'canSubmitConsignmentLot',
    labelBn: 'কনসাইনমেন্ট চালান জমা',
    labelEn: 'Submit consignment challans',
    hintBn: 'গুদামে পণ্য পাঠানোর চালান (LOT) জমা দিতে পারবে।',
    hintEn: 'May dispatch stock lots to the warehouse for QC.',
  },
  {
    key: 'canSubmitPriceProposal',
    labelBn: 'মূল্য প্রস্তাব জমা',
    labelEn: 'Submit price proposals',
    hintBn: 'সাপ্লায়ার কস্ট ও বিক্রয়মূল্য পরিবর্তনের প্রস্তাব দিতে পারবে।',
    hintEn: 'May propose supplier cost and retail price changes.',
  },
  {
    key: 'canRequestPayout',
    labelBn: 'পেআউট অনুরোধ',
    labelEn: 'Request payouts',
    hintBn: 'Available এসক্রো ব্যালেন্স থেকে পেআউট চাইতে পারবে।',
    hintEn: 'May withdraw from the available escrow balance.',
  },
  {
    key: 'canEditProfile',
    labelBn: 'প্রোফাইল সম্পাদনা',
    labelEn: 'Edit business profile',
    hintBn: 'ব্যবসার নাম, মালিকের নাম ও যোগাযোগ নম্বর বদলাতে পারবে।',
    hintEn: 'May change business name, owner name and contact number.',
  },
  {
    key: 'canEditPayoutProfile',
    labelBn: 'পেআউট অ্যাকাউন্ট পরিবর্তন',
    labelEn: 'Change payout account',
    hintBn: 'বিকাশ/ব্যাংক অ্যাকাউন্ট বদলাতে পারবে (প্রতিটি পরিবর্তন অডিট হয়)।',
    hintEn: 'May change the payout method/account (every change is audited).',
  },
  {
    key: 'canSubmitOnboardingAnswers',
    labelBn: 'অনবোর্ডিং ১৫ প্রশ্নের উত্তর',
    labelEn: 'Submit onboarding answers',
    hintBn: '১৫-প্রশ্নের অনবোর্ডিং তথ্য নিজে পূরণ করতে পারবে।',
    hintEn: 'May fill in the 15-question onboarding profile.',
  },
];

export const VENDOR_VISIBILITY_LABELS: Array<{
  key: VendorVisibilityKey;
  labelBn: string;
  labelEn: string;
  hintBn: string;
  hintEn: string;
}> = [
  {
    key: 'canViewOrders',
    labelBn: 'অর্ডার তালিকা দেখা',
    labelEn: 'View order trail',
    hintBn: 'বন্ধ করলে ভেন্ডর প্যানেলের আর্নিং অংশে অর্ডারের তালিকা দেখাবে না।',
    hintEn: 'When off, order records are omitted from the vendor payload.',
  },
  {
    key: 'canViewReturns',
    labelBn: 'রিটার্ন ও সমন্বয় দেখা',
    labelEn: 'View returns & debits',
    hintBn: 'বন্ধ করলে ৪-মুখী রিটার্ন ও ডেবিট বিবরণ ভেন্ডরের কাছে গোপন থাকবে।',
    hintEn: 'When off, 4-way return deductions are hidden from the vendor.',
  },
  {
    key: 'canViewEarningsLedger',
    labelBn: 'বিস্তারিত এসক্রো লেজার',
    labelEn: 'View escrow ledger entries',
    hintBn: 'বন্ধ করলে বিস্তারিত লেজার এন্ট্রি ও স্টেটমেন্ট সারি লুকানো থাকবে।',
    hintEn: 'When off, detailed ledger rows are stripped server-side.',
  },
  {
    key: 'canViewCommissionDetails',
    labelBn: 'কমিশন হিস্টোরি দেখা',
    labelEn: 'View commission history',
    hintBn: 'বন্ধ করলে প্রতিটি লাইনের কমিশন হার ও হিস্টোরি দেখাবে না।',
    hintEn: 'When off, line-by-line commission trails are omitted.',
  },
  {
    key: 'canViewPayoutHistory',
    labelBn: 'পেআউট হিস্টোরি দেখা',
    labelEn: 'View payout history',
    hintBn: 'বন্ধ করলে পূর্বের ও অপেক্ষমাণ পেআউট তালিকা ভেন্ডর দেখতে পাবে না।',
    hintEn: 'When off, payout request history is hidden from the vendor.',
  },
  {
    key: 'canViewStockHistory',
    labelBn: 'স্টক চালান ও QC হিস্টোরি',
    labelEn: 'View stock challan history',
    hintBn: 'বন্ধ করলে কনসাইনমেন্ট চালান ও QC ফলাফল দেখাবে না।',
    hintEn: 'When off, consignment dispatch & QC history is omitted.',
  },
  {
    key: 'canViewApprovedReviews',
    labelBn: 'অনুমোদিত রিভিউ দেখা',
    labelEn: 'View approved reviews',
    hintBn: 'বন্ধ করলে অ্যাডমিন-অনুমোদিত ক্রেতার রিভিউ ভেন্ডর প্যানেলে আসবে না।',
    hintEn: 'When off, admin-approved product reviews are hidden.',
  },
  {
    key: 'canViewPerformanceScorecard',
    labelBn: 'পারফরমেন্স স্কোরকার্ড',
    labelEn: 'View SLA scorecard',
    hintBn: 'বন্ধ করলে SLA গ্রেড ও রিটার্ন রেট স্কোরকার্ড প্রদর্শিত হবে না।',
    hintEn: 'When off, SLA performance scorecard is hidden.',
  },
];

function normalizeCapabilities(raw: Record<string, unknown> | undefined): VendorCapabilityFlags {
  const merged: VendorCapabilityFlags = { ...DEFAULT_VENDOR_CAPABILITIES };
  for (const key of Object.keys(DEFAULT_VENDOR_CAPABILITIES) as VendorCapabilityKey[]) {
    const value = raw?.[key];
    if (key === 'maxActiveProducts') {
      if (typeof value === 'number' && Number.isFinite(value)) {
        merged.maxActiveProducts = Math.max(0, Math.trunc(value));
      }
    } else if (typeof value === 'boolean') {
      merged[key] = value;
    }
  }
  return merged;
}

function normalizeVisibility(raw: Record<string, unknown> | undefined): VendorVisibilityFlags {
  const merged: VendorVisibilityFlags = { ...DEFAULT_VENDOR_VISIBILITY };
  for (const key of Object.keys(DEFAULT_VENDOR_VISIBILITY) as VendorVisibilityKey[]) {
    const value = raw?.[key];
    if (typeof value === 'boolean') {
      merged[key] = value;
    }
  }
  return merged;
}

export function getVendorCapabilities(vendorId: string): VendorCapabilityFlags {
  return normalizeCapabilities(
    readPhase4BStore().vendorControls?.[vendorId]?.capabilities as Record<string, unknown> | undefined
  );
}

export function getVendorVisibility(vendorId: string): VendorVisibilityFlags {
  return normalizeVisibility(
    readPhase4BStore().vendorControls?.[vendorId]?.visibility as Record<string, unknown> | undefined
  );
}

export function getVendorRestrictionNote(vendorId: string): string | null {
  return readPhase4BStore().vendorControls?.[vendorId]?.restrictionNoteBn ?? null;
}

export function setVendorCapabilities(
  vendorId: string,
  patch: Partial<VendorCapabilityFlags>,
  actorUsername: string,
  restrictionNoteBn?: string
): VendorCapabilityFlags {
  const store = readPhase4BStore();
  const previous = store.vendorControls?.[vendorId];
  const capabilities = normalizeCapabilities({
    ...((previous?.capabilities ?? {}) as Record<string, unknown>),
    ...patch,
  });
  const visibility = normalizeVisibility(previous?.visibility as Record<string, unknown> | undefined);
  store.vendorControls = {
    ...(store.vendorControls ?? {}),
    [vendorId]: {
      capabilities,
      visibility,
      restrictionNoteBn: restrictionNoteBn ?? previous?.restrictionNoteBn,
      updatedAt: new Date().toISOString(),
      updatedByUsername: actorUsername,
    },
  };
  writePhase4BStore(store);
  return capabilities;
}

export function setVendorVisibility(
  vendorId: string,
  patch: Partial<VendorVisibilityFlags>,
  actorUsername: string
): VendorVisibilityFlags {
  const store = readPhase4BStore();
  const previous = store.vendorControls?.[vendorId];
  const capabilities = normalizeCapabilities(previous?.capabilities as Record<string, unknown> | undefined);
  const visibility = normalizeVisibility({
    ...((previous?.visibility ?? {}) as Record<string, unknown>),
    ...patch,
  });
  store.vendorControls = {
    ...(store.vendorControls ?? {}),
    [vendorId]: {
      capabilities,
      visibility,
      restrictionNoteBn: previous?.restrictionNoteBn,
      updatedAt: new Date().toISOString(),
      updatedByUsername: actorUsername,
    },
  };
  writePhase4BStore(store);
  return visibility;
}

/**
 * Clearing admin overrides must also drop the admin-facing restriction note
 * and restore default visibility + capabilities.
 */
export function resetVendorControls(vendorId: string): VendorCapabilityFlags {
  const store = readPhase4BStore();
  if (store.vendorControls) {
    const { [vendorId]: _removed, ...rest } = store.vendorControls;
    store.vendorControls = rest;
    writePhase4BStore(store);
  }
  return getVendorCapabilities(vendorId);
}

export function vendorCan(vendorId: string, key: BooleanCapabilityKey): boolean {
  return getVendorCapabilities(vendorId)[key] === true;
}
