/**
 * Shared human-readable label dictionary & parcel safety detectors for the server PDF pipeline.
 * Ensures raw database/enum codes (`partial_verified`, `VPP_PARCEL`, `BD_POST`, `PHONE_CALL`)
 * never leak onto invoices, courier stickers, or internal reports, and catches the accidental
 * Devanagari brand fallback.
 */

export const PAYMENT_STATUS_LABELS: Record<string, { bn: string; en: string }> = {
  paid: { bn: 'পরিশোধিত', en: 'Paid' },
  paid_verified: { bn: 'পরিশোধিত (যাচাইকৃত)', en: 'Paid' },
  partial: { bn: 'আংশিক পরিশোধিত', en: 'Partial Paid' },
  partial_verified: { bn: 'আংশিক পরিশোধিত', en: 'Partial Paid' },
  unpaid: { bn: 'বাকি', en: 'Unpaid' },
  pending: { bn: 'অপেক্ষমাণ', en: 'Pending' },
  pending_verification: { bn: 'যাচাই অপেক্ষমাণ', en: 'Pending Verification' },
  under_review: { bn: 'পর্যালোচনাধীন', en: 'Under Review' },
  approved: { bn: 'অনুমোদিত', en: 'Approved' },
  rejected: { bn: 'প্রত্যাখ্যাত', en: 'Rejected' },
  refunded: { bn: 'ফেরত দেওয়া হয়েছে', en: 'Refunded' },
  failed: { bn: 'ব্যর্থ', en: 'Failed' },
  cancelled: { bn: 'বাতিল', en: 'Cancelled' },
};

export const PAYMENT_METHOD_LABELS: Record<string, { bn: string; en: string }> = {
  cod: { bn: 'ক্যাশ অন ডেলিভারি', en: 'Cash on Delivery' },
  bkash_manual: { bn: 'বিকাশ (ম্যানুয়াল)', en: 'bKash (Manual)' },
  bkash: { bn: 'বিকাশ', en: 'bKash' },
  nagad_manual: { bn: 'নগদ (ম্যানুয়াল)', en: 'Nagad (Manual)' },
  nagak_manual: { bn: 'নগদ (ম্যানুয়াল)', en: 'Nagad (Manual)' },
  nagad: { bn: 'নগদ', en: 'Nagad' },
  rocket_manual: { bn: 'রকেট (ম্যানুয়াল)', en: 'Rocket (Manual)' },
  rocket: { bn: 'রকেট', en: 'Rocket' },
  manual: { bn: 'ম্যানুয়াল পেমেন্ট', en: 'Manual Payment' },
  bank: { bn: 'ব্যাংক ট্রান্সফার', en: 'Bank Transfer' },
  card: { bn: 'কার্ড', en: 'Card' },
};

export const COURIER_PROVIDER_LABELS: Record<string, { bn: string; en: string }> = {
  pathao: { bn: 'পাঠাও', en: 'Pathao' },
  steadfast: { bn: 'স্টেডফাস্ট', en: 'Steadfast' },
  bd_post: { bn: 'বাংলাদেশ পোস্ট', en: 'Bangladesh Post' },
  redx: { bn: 'রেডএক্স', en: 'RedX' },
  carrybee: { bn: 'ক্যারিবি', en: 'CarryBee' },
  paperfly: { bn: 'পেপারফ্লাই', en: 'Paperfly' },
  ecourier: { bn: 'ই-কুরিয়ার', en: 'eCourier' },
  sundarban: { bn: 'সুন্দরবন কুরিয়ার', en: 'Sundarban Courier' },
  sa_paribahan: { bn: 'এস এ পরিবহন', en: 'SA Paribahan' },
  manual: { bn: 'ম্যানুয়াল কুরিয়ার', en: 'Manual Courier' },
};

export const BD_POST_SERVICE_LABELS: Record<string, { bn: string; en: string }> = {
  VPP_PARCEL: { bn: 'VPP Parcel (ভিপিপি পার্সেল)', en: 'VPP Parcel' },
  REGISTERED_PARCEL: { bn: 'Registered Parcel', en: 'Registered Parcel' },
  GEP: { bn: 'GEP পার্সেল', en: 'GEP Parcel' },
  EMS_DAK: { bn: 'EMS ডাক', en: 'EMS Dak' },
};

export const ORDER_SOURCE_LABELS: Record<string, { bn: string; en: string }> = {
  PHONE_CALL: { bn: 'ফোন অর্ডার', en: 'Phone Order' },
  phone_call: { bn: 'ফোন অর্ডার', en: 'Phone Order' },
  phone: { bn: 'ফোন অর্ডার', en: 'Phone Order' },
  STOREFRONT: { bn: 'ওয়েবসাইট অর্ডার', en: 'Website Order' },
  storefront: { bn: 'ওয়েবসাইট অর্ডার', en: 'Website Order' },
  web: { bn: 'ওয়েবসাইট অর্ডার', en: 'Website Order' },
  FACEBOOK: { bn: 'ফেসবুক অর্ডার', en: 'Facebook Order' },
  facebook: { bn: 'ফেসবুক অর্ডার', en: 'Facebook Order' },
  messenger: { bn: 'মেসেঞ্জার অর্ডার', en: 'Messenger Order' },
  WHATSAPP: { bn: 'হোয়াটসঅ্যাপ অর্ডার', en: 'WhatsApp Order' },
  whatsapp: { bn: 'হোয়াটসঅ্যাপ অর্ডার', en: 'WhatsApp Order' },
  ADMIN_MANUAL: { bn: 'অ্যাডমিন এন্ট্রি', en: 'Manual Order' },
  manual: { bn: 'ম্যানুয়াল অর্ডার', en: 'Manual Order' },
  pos: { bn: 'পিওএস অর্ডার', en: 'POS Order' },
};

export const ORDER_STATUS_LABELS: Record<string, { bn: string; en: string }> = {
  pending_confirmation: { bn: 'নিশ্চিতকরণ অপেক্ষমাণ', en: 'Pending Confirmation' },
  confirmed: { bn: 'নিশ্চিত', en: 'Confirmed' },
  processing: { bn: 'প্রসেসিং', en: 'Processing' },
  packed: { bn: 'প্যাকিং সম্পন্ন', en: 'Packed' },
  shipped: { bn: 'কুরিয়ারে হস্তান্তরিত', en: 'Shipped' },
  out_for_delivery: { bn: 'ডেলিভারির পথে', en: 'Out for Delivery' },
  delivered: { bn: 'ডেলিভারি সম্পন্ন', en: 'Delivered' },
  partial_delivered: { bn: 'আংশিক ডেলিভারি', en: 'Partial Delivered' },
  return_initiated: { bn: 'রিটার্ন শুরু', en: 'Return Initiated' },
  returned: { bn: 'ফেরত গৃহীত', en: 'Returned' },
  cancelled: { bn: 'বাতিল', en: 'Cancelled' },
};

export const CALL_STATUS_LABELS: Record<string, { bn: string; en: string }> = {
  pending: { bn: 'অপেক্ষমাণ (Pending)', en: 'Pending' },
  confirmed_yes: { bn: 'নিশ্চিত (হ্যাঁ)', en: 'Confirmed' },
  unreachable: { bn: 'ফোনে পাওয়া যায়নি', en: 'Unreachable' },
  cancelled_by_customer: { bn: 'গ্রাহক বাতিল করেছেন', en: 'Cancelled by Customer' },
};

function humanizeFallback(value: string | undefined): string {
  if (!value || !value.trim()) return '—';
  const cleaned = value.trim();
  if (/^[A-Z0-9_]+$/.test(cleaned) || /^[a-z0-9_]+$/.test(cleaned)) {
    return cleaned
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ');
  }
  return cleaned;
}

export function formatPaymentStatusBn(value: string | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  return PAYMENT_STATUS_LABELS[key]?.bn ?? humanizeFallback(value);
}

export function formatPaymentStatusEn(value: string | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  return PAYMENT_STATUS_LABELS[key]?.en ?? humanizeFallback(value);
}

export function formatPaymentMethodBn(value: string | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  return PAYMENT_METHOD_LABELS[key]?.bn ?? humanizeFallback(value);
}

export function formatCourierProviderBn(value: string | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  return COURIER_PROVIDER_LABELS[key]?.bn ?? humanizeFallback(value);
}

export function formatBdPostServiceLabel(value: string | undefined, locale: 'bn' | 'en' = 'en'): string {
  const key = (value ?? '').trim().toUpperCase();
  return BD_POST_SERVICE_LABELS[key]?.[locale] ?? humanizeFallback(value);
}

export function formatOrderSourceBn(value: string | undefined): string {
  if (!value) return '—';
  return ORDER_SOURCE_LABELS[value]?.bn ?? ORDER_SOURCE_LABELS[value.toLowerCase()]?.bn ?? humanizeFallback(value);
}

export function formatOrderStatusBn(value: string | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  return ORDER_STATUS_LABELS[key]?.bn ?? humanizeFallback(value);
}

export function formatCallStatusBn(value: string | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  return CALL_STATUS_LABELS[key]?.bn ?? humanizeFallback(value);
}

export function isCallPending(callStatus: string | undefined): boolean {
  const key = (callStatus ?? '').trim().toLowerCase();
  return !key || key === 'pending' || key === 'not_called' || key === 'unconfirmed';
}

export function formatDiscountBearerLabel(bearer: 'company' | 'vendor' | undefined): string {
  return bearer === 'vendor'
    ? 'ভেন্ডর (Vendor)'
    : 'কোম্পানি (Company)';
}

/** Normalizes accidental Devanagari mixing ('पंचবিন্দু') back to canonical Bengali ('পঞ্চবিন্দু'). */
export function normalizeBrandNameBn(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'পঞ্চবিন্দু';
  return trimmed.replace(/पंचবিন্দু/g, 'পঞ্চবিন্দু');
}

const FRAGILE_LIQUID_PATTERN =
  /\b(honey|glass|jar|oil|ghee|liquid|fragile|bottle|ceramic|syrup|vinegar|molasses|perfume|attar|serum)\b|মধু|কাঁচ|কাচ|বয়াম|বয়াম|তেল|ঘি|তরল|ভঙ্গুর|বোতল|সিরামিক|গুড়|গুড়|ভিনেগার|আতর|গোলাপজল/iu;

export function isFragileOrLiquidItems(
  items: ReadonlyArray<{ nameBn?: string; variantBn?: string; productNameBn?: string; variantTitleBn?: string; categoryName?: string }>,
): boolean {
  return items.some((item) => {
    const haystack = [
      item.nameBn,
      item.variantBn,
      item.productNameBn,
      item.variantTitleBn,
      item.categoryName,
    ]
      .filter(Boolean)
      .join(' ');
    return FRAGILE_LIQUID_PATTERN.test(haystack);
  });
}

/** Resolves which MFS gateway fee key applies to a payment method, or null for non-MFS methods. */
export function resolveMfsGatewayKey(paymentMethod: string | undefined): 'bkash' | 'nagad' | 'rocket' | null {
  const norm = (paymentMethod ?? '').trim().toLowerCase();
  if (norm.includes('bkash')) return 'bkash';
  if (norm.includes('nagad') || norm.includes('nagak')) return 'nagad';
  if (norm.includes('rocket')) return 'rocket';
  return null;
}
