import type { CourierProvider, OrderStatus } from '@/types/database.types';
import type { OrderGridRowDTO } from '@/types/domain';
import { getLiveCourierTrackingUrl } from '@/lib/courier/tracking-urls';

export type OrderStageTab =
  | 'all'
  | 'pending_confirmation'
  | 'confirmed'
  | 'packed'
  | 'in_transit'
  | 'delivered'
  | 'closed';

export type OrderQueueFilter =
  | 'ALL'
  | 'MISSING_COURIER'
  | 'HIGH_RISK'
  | 'CALL_TO_CONFIRM'
  | 'FIX_ADDRESS'
  | 'VERIFY_BKASH_TRX'
  | 'COLLECT_MANDATORY_ADVANCE'
  | 'READY_TO_PACK'
  | 'READY_TO_BOOK_COURIER'
  | 'HANDOVER_TO_COURIER'
  | 'SHIP_OVERDUE'
  | 'AWAITING_COD_REMITTANCE'
  | 'PROCESS_PENDING_RETURN'
  | 'COMPLETED';

export type ActiveCourierProvider = 'steadfast' | 'pathao' | 'bd_post' | 'manual';

export interface CourierHubDefaultLike {
  slug: string;
  name?: string;
  mode?: 'api' | 'manual';
  adapterType?: string;
  isActive?: boolean;
  isDefault?: boolean;
  csvExportFormat?: string;
}

/**
 * Picks the admin's configured default courier provider from the live registry list.
 */
export function resolveDefaultCourierProviderRecord<T extends CourierHubDefaultLike>(
  providers?: ReadonlyArray<T>
): T | undefined {
  if (!providers || providers.length === 0) return undefined;
  return (
    providers.find((p) => p.isDefault && p.isActive) ??
    providers.find((p) => p.isDefault) ??
    providers.find((p) => p.isActive) ??
    providers[0]
  );
}

export function normalizeActiveCourierProvider(
  raw: string | null | undefined
): ActiveCourierProvider | null {
  if (raw === 'steadfast' || raw === 'pathao' || raw === 'bd_post' || raw === 'manual') {
    return raw;
  }
  return null;
}

export function resolveDefaultActiveCourier(
  providers?: ReadonlyArray<CourierHubDefaultLike>,
  fallback: ActiveCourierProvider = 'steadfast'
): ActiveCourierProvider {
  const chosen = resolveDefaultCourierProviderRecord(providers);
  if (!chosen) return fallback;
  const fromSlug = normalizeActiveCourierProvider(chosen.slug);
  if (fromSlug) return fromSlug;
  const fromAdapter = normalizeActiveCourierProvider(chosen.adapterType);
  if (fromAdapter) return fromAdapter;
  return chosen.mode === 'manual' ? 'manual' : fallback;
}

/**
 * Precedence rule:
 * 1) Customer-chosen Bangladesh Post (post_office / bd_post) stays BD Post.
 * 2) Existing explicitly saved courier on the order is preserved.
 * 3) Otherwise use the admin's configured default courier.
 */
export function resolveOrderDefaultActiveCourier(
  order: Partial<Pick<OrderGridRowDTO, 'courierProvider' | 'courierSlug' | 'deliveryMethod'>> | null | undefined,
  providers?: ReadonlyArray<CourierHubDefaultLike>,
  fallback: ActiveCourierProvider = 'steadfast'
): ActiveCourierProvider {
  if (order?.deliveryMethod === 'post_office' || order?.courierProvider === 'bd_post') {
    return 'bd_post';
  }
  const explicit = normalizeActiveCourierProvider(order?.courierProvider);
  if (explicit) return explicit;
  const slugMatch = normalizeActiveCourierProvider(order?.courierSlug);
  if (slugMatch) return slugMatch;
  return resolveDefaultActiveCourier(providers, fallback);
}

export function resolveDefaultBulkExportFormat(
  providers?: ReadonlyArray<CourierHubDefaultLike>,
  fallback: 'pathao' | 'steadfast' | 'bd_post' | 'redx' | 'carrybee' | 'paperfly' | 'ecourier' | 'generic' = 'steadfast'
): 'pathao' | 'steadfast' | 'bd_post' | 'redx' | 'carrybee' | 'paperfly' | 'ecourier' | 'generic' {
  const valid = new Set(['pathao', 'steadfast', 'bd_post', 'redx', 'carrybee', 'paperfly', 'ecourier', 'generic']);
  const chosen = resolveDefaultCourierProviderRecord(providers);
  const candidate = (chosen?.csvExportFormat || chosen?.slug || '').trim().toLowerCase();
  if (valid.has(candidate)) {
    return candidate as 'pathao' | 'steadfast' | 'bd_post' | 'redx' | 'carrybee' | 'paperfly' | 'ecourier' | 'generic';
  }
  return fallback;
}

export const CUSTOM_COURIER_PRESETS: ReadonlyArray<{
  bn: string;
  en: string;
}> = [
  { bn: 'সুন্দরবন কুরিয়ার', en: 'Sundarban Courier' },
  { bn: 'এস.এ পরিবহন', en: 'SA Paribahan' },
  { bn: 'পেপারফ্লাই', en: 'Paperfly' },
  { bn: 'ই-কুরিয়ার', en: 'eCourier' },
  { bn: 'লোকাল রাইডার', en: 'Local Rider' },
];

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { bn: string; en: string; tone: 'muted' | 'amber' | 'sky' | 'emerald' | 'rose' }
> = {
  pending_confirmation: { bn: 'কল বাকি', en: 'Pending Call', tone: 'amber' },
  confirmed: { bn: 'কনফার্মড', en: 'Confirmed', tone: 'sky' },
  packed: { bn: 'প্যাকড', en: 'Packed', tone: 'sky' },
  shipped: { bn: 'শিপড', en: 'Shipped', tone: 'sky' },
  out_for_delivery: { bn: 'ডেলিভারির পথে', en: 'Out for Delivery', tone: 'amber' },
  delivered: { bn: 'ডেলিভার্ড', en: 'Delivered', tone: 'emerald' },
  partial_delivered: { bn: 'আংশিক ডেলিভার্ড', en: 'Partial Delivered', tone: 'amber' },
  return_initiated: { bn: 'রিটার্ন চলছে', en: 'Return Initiated', tone: 'rose' },
  returned: { bn: 'রিটার্ন হয়েছে', en: 'Returned', tone: 'rose' },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', tone: 'muted' },
};

export type OrderRiskTier = 'low' | 'medium' | 'high';

export interface OrderRiskSummary {
  score: number;
  tier: OrderRiskTier;
  tone: 'emerald' | 'amber' | 'rose';
  labelBn: string;
  labelEn: string;
  isDuplicateFlagged: boolean;
  isAdvanceMandatory: boolean;
}

/** Resolves display tier, tone, and flags from an order's 0..100 risk score. */
export function resolveOrderRiskSummary(
  ord: Partial<OrderGridRowDTO>
): OrderRiskSummary {
  const rawScore =
    typeof ord.riskScore === 'number' && Number.isFinite(ord.riskScore)
      ? ord.riskScore
      : 0;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const isDuplicateFlagged = Boolean(ord.isDuplicateFlagged);
  const isAdvanceMandatory = Boolean(ord.isAdvanceMandatory);

  const tier: OrderRiskTier =
    score >= 70 ? 'high' : score >= 40 ? 'medium' : 'low';

  if (tier === 'high') {
    return {
      score,
      tier,
      tone: 'rose',
      labelBn: 'উচ্চ ঝুঁকি',
      labelEn: 'High Risk',
      isDuplicateFlagged,
      isAdvanceMandatory,
    };
  }
  if (tier === 'medium') {
    return {
      score,
      tier,
      tone: 'amber',
      labelBn: 'মাঝারি ঝুঁকি',
      labelEn: 'Medium Risk',
      isDuplicateFlagged,
      isAdvanceMandatory,
    };
  }
  return {
    score,
    tier,
    tone: 'emerald',
    labelBn: 'কম ঝুঁকি',
    labelEn: 'Low Risk',
    isDuplicateFlagged,
    isAdvanceMandatory,
  };
}

export interface OrderPaymentSummary {
  totalPoisha: number;
  verifiedPaidPoisha: number;
  pendingClaimPoisha: number;
  duePoisha: number;
  isFullyPaid: boolean;
  hasPendingVerification: boolean;
  isAdvanceMandatory: boolean;
  trxId: string | null;
  netProfitPoisha: number | null;
}

export interface PendingMfsSubmissionLike {
  submissionId?: string;
  orderNo: string;
  trxId: string;
  provider?: 'bkash' | 'nagad' | 'rocket';
  senderPhone?: string;
  senderPhoneMasked?: string;
  senderPhoneMatchesOrderPhone?: boolean;
  submittedAmountPoisha: number;
  expectedPayablePoisha?: number;
  status: string;
  submittedByRole?: string;
  submittedByUsername?: string;
  submittedAt?: string;
  reviewedByUsername?: string | null;
  reviewedAt?: string | null;
  reviewNoteBn?: string | null;
}

export type CanonicalBdPostServiceType =
  | 'VPP_PARCEL'
  | 'GEP'
  | 'EMS_DAK'
  | 'REGISTERED_PARCEL';

export function normalizeBdPostServiceType(
  raw: string | null | undefined,
  hasCodDue = true
): CanonicalBdPostServiceType {
  const norm = (raw ?? '').trim().toLowerCase();
  if (norm === 'gep') return 'GEP';
  if (norm === 'ems' || norm === 'ems_dak') return 'EMS_DAK';
  if (norm === 'registered_parcel') return 'REGISTERED_PARCEL';
  if (norm === 'vpp_cod' || norm === 'vpp_parcel') return 'VPP_PARCEL';
  return hasCodDue ? 'VPP_PARCEL' : 'REGISTERED_PARCEL';
}

export function getAllowedNextStatuses(
  status: OrderStatus | undefined
): OrderStatus[] {
  switch (status) {
    case 'pending_confirmation':
      return ['confirmed', 'cancelled'];
    case 'confirmed':
      return ['packed', 'cancelled'];
    case 'packed':
      return ['shipped', 'cancelled'];
    case 'shipped':
      return ['out_for_delivery', 'delivered', 'return_initiated'];
    case 'out_for_delivery':
      return ['delivered', 'return_initiated'];
    case 'delivered':
      return ['return_initiated', 'returned'];
    case 'return_initiated':
      return ['returned'];
    default:
      return [];
  }
}

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || hasAsciiControlChar(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function computeOrderPaymentSummary(
  ord: Partial<OrderGridRowDTO>,
  pendingSubmission?: PendingMfsSubmissionLike | null
): OrderPaymentSummary {
  const totalPoisha = Math.max(0, Math.round(ord.totalPayablePoisha ?? 0));
  const verifiedPaidPoisha = Math.max(0, Math.round(ord.advancePaidPoisha ?? 0));
  const rawDue =
    typeof ord.codCollectablePoisha === 'number'
      ? Math.max(0, Math.round(ord.codCollectablePoisha))
      : Math.max(0, totalPoisha - verifiedPaidPoisha);

  const isPendingSubmission =
    pendingSubmission != null &&
    (pendingSubmission.status === 'pending_verification' ||
      pendingSubmission.status === 'submitted' ||
      pendingSubmission.status === 'under_review');

  const pendingClaimPoisha = isPendingSubmission
    ? Math.max(0, Math.round(pendingSubmission.submittedAmountPoisha ?? 0))
    : 0;

  const isClosedOrder =
    ord.status === 'cancelled' || ord.status === 'returned';

  const hasPendingVerification =
    !isClosedOrder &&
    (isPendingSubmission ||
      (Boolean(ord.manualPaymentTrxId) &&
        verifiedPaidPoisha === 0 &&
        ord.paymentStatus === 'unpaid'));

  const isFullyPaid =
    rawDue === 0 &&
    (totalPoisha === 0 ||
      verifiedPaidPoisha >= totalPoisha ||
      ord.paymentStatus === 'paid_verified' ||
      ord.paymentStatus === 'remitted');

  return {
    totalPoisha,
    verifiedPaidPoisha,
    pendingClaimPoisha,
    duePoisha: rawDue,
    isFullyPaid,
    hasPendingVerification,
    isAdvanceMandatory: Boolean(ord.isAdvanceMandatory),
    trxId: pendingSubmission?.trxId ?? ord.manualPaymentTrxId ?? null,
    netProfitPoisha:
      typeof ord.estimatedNetProfitPoisha === 'number'
        ? Math.round(ord.estimatedNetProfitPoisha)
        : null,
  };
}

export interface OrderTrackingDisplay {
  provider: CourierProvider;
  courierLabel: string;
  isCustomCourier: boolean;
  trackingCode: string | null;
  hasInvalidTrackingCode: boolean;
  consignmentId: string | null;
  trackingUrl: string | null;
  isCustomTrackingUrl: boolean;
  hasTracking: boolean;
}

export function getCourierProviderLabel(
  provider: CourierProvider | undefined | null,
  customCourierName: string | null | undefined,
  locale: 'bn' | 'en' = 'bn'
): string {
  const custom = (customCourierName ?? '').trim();
  if (provider === 'manual') {
    if (custom) return custom;
    return locale === 'bn' ? 'কাস্টম কুরিয়ার' : 'Custom Courier';
  }
  if (provider === 'steadfast') return 'Steadfast';
  if (provider === 'pathao') return 'Pathao';
  if (provider === 'bd_post') {
    return locale === 'bn' ? 'ডাক বিভাগ' : 'BD Post';
  }
  if (provider === 'redx') return 'RedX';
  return locale === 'bn' ? 'অনির্ধারিত' : 'Unassigned';
}

export function getSuggestedTrackingUrl(
  provider: ActiveCourierProvider,
  trackingCode: string | null | undefined,
  consignmentId?: string | null
): string | null {
  const code = (trackingCode ?? '').trim();
  const cns = (consignmentId ?? '').trim();
  if (provider === 'steadfast' && code) {
    return getLiveCourierTrackingUrl('steadfast', code, cns);
  }
  if (provider === 'pathao' && (cns || code)) {
    return getLiveCourierTrackingUrl('pathao', code, cns);
  }
  if (provider === 'bd_post' && code) {
    return getLiveCourierTrackingUrl('bd_post', code, cns);
  }
  return null;
}

const PLACEHOLDER_TRACKING_CODES = new Set([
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
  'tbd',
  'xxx',
  'dummy',
  'sample',
  'consignment_id=none',
]);

const VALID_TRACKING_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;

export function isInvalidOrPlaceholderTrackingCode(
  raw: string | null | undefined
): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed.length < 3 || trimmed.length > 64) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (
    PLACEHOLDER_TRACKING_CODES.has(lower) ||
    lower.includes('consignment_id=none') ||
    /^[._-]+$/.test(trimmed)
  ) {
    return true;
  }
  return !VALID_TRACKING_CODE_PATTERN.test(trimmed);
}

export function resolveOrderTrackingDisplay(
  ord: Partial<OrderGridRowDTO>,
  locale: 'bn' | 'en' = 'bn',
  defaultProvider: CourierProvider = 'steadfast'
): OrderTrackingDisplay {
  const provider: CourierProvider =
    ord.deliveryMethod === 'post_office'
      ? 'bd_post'
      : ord.courierProvider ?? defaultProvider;
  const isCustomCourier = provider === 'manual';
  const trackingCode = (ord.trackingCode ?? '').trim() || null;
  const hasInvalidTrackingCode = Boolean(
    trackingCode && isInvalidOrPlaceholderTrackingCode(trackingCode)
  );
  const usableTrackingCode = hasInvalidTrackingCode ? null : trackingCode;
  const consignmentId = (ord.consignmentId ?? '').trim() || null;
  const rawCustomUrl = (ord.customTrackingUrl ?? '').trim();
  const hasCustomUrl = isSafeHttpUrl(rawCustomUrl);

  let trackingUrl: string | null = null;
  if (hasCustomUrl) {
    trackingUrl = rawCustomUrl;
  } else if (
    provider === 'steadfast' ||
    provider === 'pathao' ||
    provider === 'bd_post'
  ) {
    trackingUrl = getSuggestedTrackingUrl(provider, usableTrackingCode, consignmentId);
  }

  return {
    provider,
    courierLabel: getCourierProviderLabel(provider, ord.customCourierName, locale),
    isCustomCourier,
    trackingCode,
    hasInvalidTrackingCode,
    consignmentId,
    trackingUrl,
    isCustomTrackingUrl: hasCustomUrl,
    hasTracking: Boolean(usableTrackingCode || consignmentId),
  };
}

export interface DispatchValidationInput {
  courierProvider: string;
  customCourierName: string;
  trackingCode: string;
  consignmentId?: string;
  customTrackingUrl: string;
  requireTracking?: boolean;
}

export interface DispatchValidationResult {
  valid: boolean;
  errorBn?: string;
  errorEn?: string;
  normalized?: {
    courierProvider: ActiveCourierProvider;
    customCourierName: string | null;
    trackingCode: string;
    consignmentId: string | null;
    customTrackingUrl: string | null;
  };
}

const BANGLA_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function cleanIdentifierCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[০-৯]/g, (ch) => BANGLA_DIGIT_MAP[ch] ?? ch)
    .trim()
    .replace(/\s+/g, '');
}

export function normalizeIdentifierKey(raw: string | null | undefined): string {
  return cleanIdentifierCode(raw).toUpperCase();
}

export interface ClientDuplicateTrackingHit {
  field: 'trackingCode' | 'consignmentId';
  value: string;
  conflictOrderNo: string;
}

export function findClientDuplicateTracking(
  orders: ReadonlyArray<Partial<OrderGridRowDTO>>,
  params: {
    trackingCode?: string | null;
    consignmentId?: string | null;
    excludeOrderNo?: string | null;
  }
): ClientDuplicateTrackingHit | null {
  const cleanTrk = cleanIdentifierCode(params.trackingCode);
  const trkKey = normalizeIdentifierKey(params.trackingCode);
  const cleanCns = cleanIdentifierCode(params.consignmentId);
  const cnsKey = normalizeIdentifierKey(params.consignmentId);
  if (!trkKey && !cnsKey) return null;

  const excludeNorm = params.excludeOrderNo
    ? params.excludeOrderNo.trim().toUpperCase()
    : null;

  for (const other of orders) {
    if (!other.orderNo) continue;
    if (other.status === 'cancelled' || other.status === 'returned') continue;
    if (excludeNorm && other.orderNo.toUpperCase() === excludeNorm) continue;

    const otherTrkKey = normalizeIdentifierKey(other.trackingCode);
    const otherCnsKey = normalizeIdentifierKey(other.consignmentId);

    if (trkKey && (otherTrkKey === trkKey || otherCnsKey === trkKey)) {
      return {
        field: 'trackingCode',
        value: cleanTrk,
        conflictOrderNo: other.orderNo,
      };
    }
    if (cnsKey && (otherCnsKey === cnsKey || otherTrkKey === cnsKey)) {
      return {
        field: 'consignmentId',
        value: cleanCns,
        conflictOrderNo: other.orderNo,
      };
    }
  }
  return null;
}

export interface ClientDuplicateBkashHit {
  trxId: string;
  conflictOrderNo: string;
}

export function findClientDuplicateBkashTrx(
  orders: ReadonlyArray<Partial<OrderGridRowDTO>>,
  submissions: ReadonlyArray<PendingMfsSubmissionLike>,
  rawTrxId: string | null | undefined,
  excludeOrderNo?: string | null
): ClientDuplicateBkashHit | null {
  const trxKey = normalizeIdentifierKey(rawTrxId);
  if (trxKey.length < 4) return null;
  const excludeNorm = excludeOrderNo
    ? excludeOrderNo.trim().toUpperCase()
    : null;

  for (const other of orders) {
    if (!other.orderNo) continue;
    if (other.status === 'cancelled') continue;
    if (excludeNorm && other.orderNo.toUpperCase() === excludeNorm) continue;
    if (normalizeIdentifierKey(other.manualPaymentTrxId) === trxKey) {
      return { trxId: trxKey, conflictOrderNo: other.orderNo };
    }
  }

  for (const sub of submissions) {
    if (sub.status === 'rejected') continue;
    if (excludeNorm && sub.orderNo.toUpperCase() === excludeNorm) continue;
    if (normalizeIdentifierKey(sub.trxId) === trxKey) {
      return { trxId: trxKey, conflictOrderNo: sub.orderNo };
    }
  }
  return null;
}

export function validateDispatchInput(
  input: DispatchValidationInput
): DispatchValidationResult {
  const allowed: ActiveCourierProvider[] = ['steadfast', 'pathao', 'bd_post', 'manual'];
  if (!allowed.includes(input.courierProvider as ActiveCourierProvider)) {
    return {
      valid: false,
      errorBn: 'অনুগ্রহ করে অনুমোদিত কুরিয়ার নির্বাচন করুন (Steadfast, Pathao, ডাক বিভাগ বা কাস্টম কুরিয়ার)।',
      errorEn: 'Please select a supported courier (Steadfast, Pathao, BD Post, or Custom Courier).',
    };
  }
  const courierProvider = input.courierProvider as ActiveCourierProvider;
  const customName = input.customCourierName.trim();
  if (courierProvider === 'manual' && customName.length < 2) {
    return {
      valid: false,
      errorBn: 'কাস্টম কুরিয়ারের নাম লিখুন (যেমন: সুন্দরবন কুরিয়ার বা লোকাল রাইডার)।',
      errorEn: 'Please enter the custom courier name (e.g., Sundarban Courier or Local Rider).',
    };
  }

  const rawTrackingTrimmed = (input.trackingCode ?? '').trim();
  if (rawTrackingTrimmed && /\s/.test(rawTrackingTrimmed)) {
    return {
      valid: false,
      errorBn: 'ট্র্যাকিং কোডের ভেতরে স্পেস থাকতে পারবে না (যেমন: SF-1234)।',
      errorEn: 'Tracking code cannot contain spaces (use a courier ID such as SF-1234).',
    };
  }

  const trackingCode = cleanIdentifierCode(input.trackingCode);
  const consignmentId = cleanIdentifierCode(input.consignmentId);
  const requireTracking = input.requireTracking !== false;
  if (requireTracking && trackingCode.length < 3) {
    return {
      valid: false,
      errorBn: 'ট্র্যাকিং কোড কমপক্ষে ৩ অক্ষরের হতে হবে।',
      errorEn: 'Tracking code must be at least 3 characters.',
    };
  }
  if (trackingCode && isInvalidOrPlaceholderTrackingCode(trackingCode)) {
    return {
      valid: false,
      errorBn:
        'ডামি টেক্সট, URL বা প্লেসহোল্ডার ট্র্যাকিং কোড গ্রহণযোগ্য নয় (শুধুমাত্র আসল কুরিয়ার কোড যেমন SF-1234 দিন)।',
      errorEn:
        'Placeholder text, URLs, or query fragments are not valid tracking codes (use a courier ID such as SF-1234).',
    };
  }

  const rawUrl = input.customTrackingUrl.trim();
  if (rawUrl && !isSafeHttpUrl(rawUrl)) {
    return {
      valid: false,
      errorBn: 'ট্র্যাকিং লিংক অবশ্যই সঠিক http:// বা https:// URL হতে হবে।',
      errorEn: 'Tracking link must be a valid http:// or https:// URL.',
    };
  }

  return {
    valid: true,
    normalized: {
      courierProvider,
      customCourierName: courierProvider === 'manual' ? customName : null,
      trackingCode,
      consignmentId: consignmentId || null,
      customTrackingUrl: rawUrl || null,
    },
  };
}

export function mapStatusToStage(status: OrderStatus | string | undefined): OrderStageTab {
  switch (status) {
    case 'pending_confirmation':
      return 'pending_confirmation';
    case 'confirmed':
      return 'confirmed';
    case 'packed':
      return 'packed';
    case 'shipped':
    case 'out_for_delivery':
      return 'in_transit';
    case 'delivered':
      return 'delivered';
    case 'cancelled':
    case 'return_initiated':
    case 'returned':
      return 'closed';
    default:
      return 'all';
  }
}

export function summarizeOrderStages(
  orders: ReadonlyArray<Partial<OrderGridRowDTO>>
): Record<OrderStageTab, number> {
  const counts: Record<OrderStageTab, number> = {
    all: orders.length,
    pending_confirmation: 0,
    confirmed: 0,
    packed: 0,
    in_transit: 0,
    delivered: 0,
    closed: 0,
  };
  for (const ord of orders) {
    const stage = mapStatusToStage(ord.status);
    if (stage !== 'all') {
      counts[stage] += 1;
    }
  }
  return counts;
}

export function filterOrdersMinimal<T extends Partial<OrderGridRowDTO>>(
  orders: ReadonlyArray<T>,
  filters: {
    stage: OrderStageTab;
    queueFilter: OrderQueueFilter;
    search: string;
  }
): T[] {
  const q = filters.search.trim().toLowerCase();
  return orders.filter((ord) => {
    if (filters.stage !== 'all' && mapStatusToStage(ord.status) !== filters.stage) {
      return false;
    }
    if (filters.queueFilter === 'MISSING_COURIER') {
      if (!ord.courierReadiness || ord.courierReadiness.isReady) {
        return false;
      }
    } else if (filters.queueFilter === 'HIGH_RISK') {
      if (resolveOrderRiskSummary(ord).tier !== 'high') {
        return false;
      }
    } else if (filters.queueFilter !== 'ALL') {
      if (ord.nextBestAction !== filters.queueFilter) {
        return false;
      }
    }
    if (!q) return true;
    return (
      (ord.orderNo ?? '').toLowerCase().includes(q) ||
      (ord.customerName ?? '').toLowerCase().includes(q) ||
      (ord.customerPhone ?? '').toLowerCase().includes(q) ||
      (ord.districtNameBn ?? '').toLowerCase().includes(q) ||
      (ord.upazilaNameBn ?? '').toLowerCase().includes(q) ||
      (ord.postCode ?? '').toLowerCase().includes(q) ||
      (ord.recipientCity ?? '').toLowerCase().includes(q) ||
      (ord.recipientZone ?? '').toLowerCase().includes(q) ||
      (ord.trackingCode ?? '').toLowerCase().includes(q) ||
      (ord.customCourierName ?? '').toLowerCase().includes(q)
    );
  });
}

export function getAllowedSecondaryStatuses(
  status: OrderStatus | undefined
): OrderStatus[] {
  switch (status) {
    case 'pending_confirmation':
      return ['cancelled'];
    case 'confirmed':
      return ['cancelled'];
    case 'packed':
      return ['cancelled'];
    case 'shipped':
      return ['delivered', 'return_initiated'];
    case 'out_for_delivery':
      return ['return_initiated'];
    case 'delivered':
      return ['return_initiated'];
    case 'return_initiated':
      return ['returned'];
    default:
      return [];
  }
}
