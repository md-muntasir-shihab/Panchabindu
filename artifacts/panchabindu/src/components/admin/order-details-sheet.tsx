'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Link2,
  MapPin,
  MessageSquare,
  Minus,
  Package,
  PhoneCall,
  PhoneMissed,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Truck,
  Wallet,
  X,
  XSquare,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { formatPoishaToBdt } from '@/lib/money';
import { poishaToExactTakaString, tryParseNonNegativeTakaToPoisha } from '@/lib/admin/money-input';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { localizedField } from '@/lib/i18n/ui-text';
import {
  composeCourierRecipientArea,
  deriveCourierFieldsFromAddress,
  extractLocalityArea,
  getPathaoZonesForDistrict,
} from '@/lib/geo/bd-courier-geo';
import {
  getDivisionForDistrict,
  resolveDirectoryDefaultsForGeo,
} from '@/lib/geo/bd-address-directory';
import { BangladeshAddressPicker } from '@/components/geo/bangladesh-address-picker';
import { FunctionInfoBadge } from '@/components/ui/primitives';
import { evaluateAddressQuality, normalizeBdPhone, normalizeDigits } from '@/lib/validators';
import {
  CUSTOM_COURIER_PRESETS,
  ORDER_STATUS_META,
  computeOrderPaymentSummary,
  findClientDuplicateBkashTrx,
  findClientDuplicateTracking,
  getAllowedNextStatuses,
  getSuggestedTrackingUrl,
  isSafeHttpUrl,
  normalizeBdPostServiceType,
  resolveOrderDefaultActiveCourier,
  validateDispatchInput,
  type ActiveCourierProvider,
  type CanonicalBdPostServiceType,
  type PendingMfsSubmissionLike,
} from '@/lib/admin/order-management';
import type { CourierProviderPublicDTO } from '@/types/domain';
import type {
  OrderSource,
  OrderStatus,
  PaymentMethod,
} from '@/types/database.types';
import type { MinimalOrderRow } from './orders-grid-minimal';
import { focusOrderDetailsSection } from './order-details-navigation';
import type { CategoryRecord, PublicSafeSiteSettingsDTO } from '@/lib/db/repository';
import { productImageFallback } from '@/lib/storefront/product-image';
import { resolveProductVariantImage } from '@/lib/admin/smart-order-cart';
import { SmartCatalogProductPicker } from './smart-catalog-product-picker';

interface ProductCatalogOption {
  productId?: string;
  id?: string;
  categoryId?: string | null;
  status?: string;
  nameBn?: string;
  nameEn?: string;
  images?: string[] | null;
  variants?: Array<{
    variantId: string;
    titleBn?: string;
    titleEn?: string;
    publicSku?: string;
    salePricePoisha?: number;
    stockAvailable?: number;
    weightGrams?: number;
    imageUrl?: string | null;
  }>;
}

export interface OrderDetailsSheetProps {
  order: MinimalOrderRow | null;
  initialFocus?: 'top' | 'payment' | 'courier';
  locale: 'bn' | 'en';
  isVendor: boolean;
  isSuperAdmin: boolean;
  /** Signed-in operator's username, used to detect their own maker entries. */
  currentUsername?: string;
  products: ProductCatalogOption[];
  categories?: CategoryRecord[];
  allOrders?: ReadonlyArray<MinimalOrderRow>;
  manualPaymentSubmissions: PendingMfsSubmissionLike[];
  courierHubProviders?: ReadonlyArray<CourierProviderPublicDTO>;
  siteSettings: PublicSafeSiteSettingsDTO;
  getOrderStatusUrl: (ord: MinimalOrderRow) => string | undefined;
  onClose: () => void;
  onRefreshWorkspace: () => Promise<void>;
  onLogCall: (orderNo: string) => void;
  onOpenMessage: (ord: MinimalOrderRow) => void;
  onOpenPrint: (orderNo: string) => void;
  onFeedback?: (fb: { type: 'success' | 'error'; text: string }) => void;
}

interface EditableOrderItem {
  productId: string;
  variantId: string;
  productNameBn: string;
  variantTitleBn: string;
  publicSku: string;
  quantity: number;
  unitSalePricePoisha: number;
  lineSubtotalPoisha: number;
}

const COURIER_OPTIONS: ReadonlyArray<{
  key: ActiveCourierProvider;
  labelBn: string;
  labelEn: string;
}> = [
  { key: 'steadfast', labelBn: 'Steadfast', labelEn: 'Steadfast' },
  { key: 'pathao', labelBn: 'Pathao', labelEn: 'Pathao' },
  { key: 'bd_post', labelBn: 'ডাক বিভাগ', labelEn: 'BD Post' },
  { key: 'manual', labelBn: 'কাস্টম কুরিয়ার', labelEn: 'Custom Courier' },
];

const PAYMENT_STATUS_LABELS: Record<string, { bn: string; en: string }> = {
  unpaid: { bn: 'অপরিশোধিত (COD)', en: 'Unpaid (COD)' },
  partial_verified: { bn: 'আংশিক অগ্রিম যাচাইকৃত', en: 'Partially Paid' },
  paid_verified: { bn: 'সম্পূর্ণ পরিশোধিত', en: 'Fully Paid' },
  remitted: { bn: 'কুরিয়ার সেটেল্ড', en: 'Remitted' },
  refunded: { bn: 'রিফান্ডেড', en: 'Refunded' },
};

const SUBMISSION_STATUS_LABELS: Record<
  string,
  { bn: string; en: string; toneClass: string }
> = {
  pending_verification: {
    bn: 'যাচাই বাকি (ধাপ ২)',
    en: 'Pending Verification',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  submitted: {
    bn: 'যাচাই বাকি (ধাপ ২)',
    en: 'Pending Verification',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  under_review: {
    bn: 'পর্যালোচনাধীন',
    en: 'Under Review',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  approved: {
    bn: 'যাচাইকৃত (Approved)',
    en: 'Verified',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
  rejected: {
    bn: 'প্রত্যাখ্যাত (Rejected)',
    en: 'Rejected',
    toneClass: 'text-rose-700 dark:text-rose-400',
  },
  reversed: {
    bn: 'রিভার্সড',
    en: 'Reversed',
    toneClass: 'text-muted',
  },
};

function formatDateTime(iso: string | null | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function detectBdCarrier(phone: string): string | null {
  const norm = normalizeBdPhone(phone);
  if (!norm) return null;
  const pfx = norm.slice(0, 3);
  if (pfx === '017' || pfx === '013') return 'Grameenphone (GP)';
  if (pfx === '018') return 'Robi';
  if (pfx === '019' || pfx === '014') return 'Banglalink';
  if (pfx === '015') return 'Teletalk';
  if (pfx === '016') return 'Airtel';
  return 'BD Mobile';
}

/**
 * Every /api/admin/workspace POST is a state-changing request and is verified
 * against the signed session's CSRF token. Send it whenever we hold one.
 */
function adminMutationHeaders(): Record<string, string> {
  const csrf =
    typeof window !== 'undefined'
      ? window.sessionStorage.getItem('bg_admin_csrf_token')
      : null;
  return {
    'Content-Type': 'application/json',
    ...(csrf ? { 'x-csrf-token': csrf } : {}),
  };
}

export function OrderDetailsSheet({
  order,
  initialFocus = 'top',
  locale,
  isVendor,
  isSuperAdmin,
  currentUsername,
  products,
  categories = [],
  allOrders,
  manualPaymentSubmissions,
  courierHubProviders,
  siteSettings,
  getOrderStatusUrl,
  onClose,
  onRefreshWorkspace,
  onLogCall,
  onOpenMessage,
  onOpenPrint,
  onFeedback,
}: OrderDetailsSheetProps) {
  const bn = locale === 'bn';
  const paymentCourierSectionRef = React.useRef<HTMLElement>(null);
  const customerSectionRef = React.useRef<HTMLElement>(null);
  const itemsSectionRef = React.useRef<HTMLElement>(null);
  const statusSectionRef = React.useRef<HTMLElement>(null);
  const goToSection = (ref: React.RefObject<HTMLElement | null>) => {
    focusOrderDetailsSection(ref.current);
  };

  // Customer & Address state
  const [customerName, setCustomerName] = React.useState('');
  const [customerPhone, setCustomerPhone] = React.useState('');
  const [divisionId, setDivisionId] = React.useState(6);
  const [districtId, setDistrictId] = React.useState(47);
  const [upazilaId, setUpazilaId] = React.useState(365);
  const [localityArea, setLocalityArea] = React.useState('');
  const [streetAddress, setStreetAddress] = React.useState('');
  const [landmark, setLandmark] = React.useState('');

  // Items state
  const [items, setItems] = React.useState<EditableOrderItem[]>([]);

  // Financial & Payment state
  const [discountTakaInput, setDiscountTakaInput] = React.useState('0');
  const [deliveryChargeTakaInput, setDeliveryChargeTakaInput] = React.useState('0');
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>('cod');

  // Courier, Tracking & Geo state
  const [courierProvider, setCourierProvider] =
    React.useState<ActiveCourierProvider>('steadfast');
  const [customCourierName, setCustomCourierName] = React.useState('');
  const [trackingCode, setTrackingCode] = React.useState('');
  const [consignmentId, setConsignmentId] = React.useState('');
  const [trackingUrl, setTrackingUrl] = React.useState('');
  const [urlManuallyEdited, setUrlManuallyEdited] = React.useState(false);

  const [postCode, setPostCode] = React.useState('');
  const [postOffice, setPostOffice] = React.useState('');
  const [recipientCity, setRecipientCity] = React.useState('');
  const [recipientZone, setRecipientZone] = React.useState('');
  const [recipientArea, setRecipientArea] = React.useState('');
  const [pathaoStoreName, setPathaoStoreName] = React.useState('');
  const [pathaoItemType, setPathaoItemType] = React.useState<
    'parcel' | 'document' | 'fragile'
  >('parcel');
  const [totalWeightGrams, setTotalWeightGrams] = React.useState(500);
  const [bdPostServiceType, setBdPostServiceType] =
    React.useState<CanonicalBdPostServiceType>('VPP_PARCEL');
  const [specialInstruction, setSpecialInstruction] = React.useState('');
  const [showGeoDetails, setShowGeoDetails] = React.useState(false);

  // Call, Status & Notes state
  const [orderStatus, setOrderStatus] = React.useState<OrderStatus>(
    'pending_confirmation'
  );
  const [orderSource, setOrderSource] = React.useState<OrderSource>('storefront');
  const [callStatus, setCallStatus] = React.useState<
    | 'pending'
    | 'confirmed_yes'
    | 'not_answered_busy'
    | 'cancelled_no'
    | 'call_back_requested'
  >('pending');
  const [callStatusNote, setCallStatusNote] = React.useState('');
  const [staffNote, setStaffNote] = React.useState('');
  const [overrideReason, setOverrideReason] = React.useState('');

  // এক ধাপে অগ্রিম / বিকাশ যাচাই — একটাই ফর্ম, আলাদা "ধাপ ১ / ধাপ ২" নেই
  const [showAddAdvance, setShowAddAdvance] = React.useState(false);
  const [advSenderPhone, setAdvSenderPhone] = React.useState('');
  const [advAmountTaka, setAdvAmountTaka] = React.useState('');
  const [advTrxId, setAdvTrxId] = React.useState('');
  const [advNote, setAdvNote] = React.useState('');
  const [isSubmittingAdvance, setIsSubmittingAdvance] = React.useState(false);

  const [verifyingTrx, setVerifyingTrx] = React.useState<string | null>(null);

  // Save & UI feedback state
  const [isSaving, setIsSaving] = React.useState(false);
  const [panelFeedback, setPanelFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const hydratedOrderKeyRef = React.useRef<string | null>(null);

  // Hydrate form whenever the opened order changes or its server snapshot updates
  React.useEffect(() => {
    if (!order?.orderNo) {
      hydratedOrderKeyRef.current = null;
      return;
    }

    const orderKey = `${order.orderNo}|${order.status}|${order.advancePaidPoisha}|${order.codCollectablePoisha}|${order.trackingCode ?? ''}|${order.customTrackingUrl ?? ''}|${order.courierProvider ?? ''}|${order.discountPoisha ?? 0}|${order.deliveryChargePoisha ?? 0}`;
    const isNewOrder =
      hydratedOrderKeyRef.current === null ||
      !hydratedOrderKeyRef.current.startsWith(`${order.orderNo}|`);

    if (hydratedOrderKeyRef.current === orderKey) return;
    hydratedOrderKeyRef.current = orderKey;

    setCustomerName(order.customerName ?? '');
    setCustomerPhone(order.customerPhone ?? '');
    const distId = order.districtId ?? 47;
    const upzId = order.upazilaId ?? 365;
    const extractedArea = extractLocalityArea(
      order.recipientArea,
      order.streetAddress
    );
    const dirGeo = resolveDirectoryDefaultsForGeo({
      districtId: distId,
      upazilaId: upzId,
      existingPostCode: order.postCode,
      existingArea: extractedArea,
      existingPostOffice: order.postOffice,
    });
    const resolvedLocalityArea = extractedArea || dirGeo.area || '';
    setDivisionId(order.divisionId ?? getDivisionForDistrict(distId)?.id ?? dirGeo.divisionId);
    setDistrictId(distId);
    setUpazilaId(upzId);
    setLocalityArea(resolvedLocalityArea);
    setStreetAddress(order.streetAddress ?? '');
    setLandmark(order.landmark ?? '');

    const derivedCourier = deriveCourierFieldsFromAddress({
      districtId: distId,
      upazilaId: upzId,
      area: resolvedLocalityArea,
      streetAddress: order.streetAddress,
      postCode: order.postCode || dirGeo.postCode,
    });
    setPostCode(order.postCode || dirGeo.postCode || derivedCourier.postCode);
    setPostOffice(order.postOffice || dirGeo.postOffice);
    setRecipientCity(order.recipientCity || derivedCourier.recipientCity);
    setRecipientZone(order.recipientZone || derivedCourier.recipientZone);
    setRecipientArea(order.recipientArea || derivedCourier.recipientArea);
    setPathaoStoreName(
      order.pathaoStoreName ||
        siteSettings.pathaoDefaultStoreName ||
        'Panchabindu Store'
    );
    setPathaoItemType(
      order.pathaoItemType || siteSettings.pathaoDefaultItemType || 'parcel'
    );
    setTotalWeightGrams(order.totalWeightGrams || 500);
    setBdPostServiceType(
      normalizeBdPostServiceType(
        order.bdPostServiceType || siteSettings.defaultBdPostServiceType,
        (order.codCollectablePoisha ?? 0) > 0
      )
    );
    setSpecialInstruction(order.specialInstruction || '');

    setItems(
      order.items && order.items.length > 0
        ? order.items.map((item) => ({ ...item }))
        : []
    );

    setDiscountTakaInput(poishaToExactTakaString(order.discountPoisha ?? 0));
    setDeliveryChargeTakaInput(poishaToExactTakaString(order.deliveryChargePoisha ?? 0));
    setPaymentMethod(
      order.paymentMethod === 'bkash_manual' ? 'bkash_manual' : 'cod'
    );

    const nextProvider: ActiveCourierProvider = resolveOrderDefaultActiveCourier(
      order,
      courierHubProviders
    );
    const nextCode = (order.trackingCode ?? '').trim();
    const nextCns = (order.consignmentId ?? '').trim();
    const savedCustomUrl = (order.customTrackingUrl ?? '').trim();

    setCourierProvider(nextProvider);
    setCustomCourierName((order.customCourierName ?? '').trim());
    setTrackingCode(nextCode);
    setConsignmentId(nextCns);

    if (savedCustomUrl) {
      setTrackingUrl(savedCustomUrl);
      setUrlManuallyEdited(true);
    } else {
      setTrackingUrl(
        getSuggestedTrackingUrl(nextProvider, nextCode, nextCns) ?? ''
      );
      setUrlManuallyEdited(false);
    }

    setOrderStatus(order.status ?? 'pending_confirmation');
    setOrderSource(order.source ?? 'storefront');
    setCallStatus(order.callStatus ?? 'pending');
    setCallStatusNote(order.callStatusNote ?? '');
    setStaffNote(order.internalStaffNote ?? '');
    setOverrideReason('');

    if (isNewOrder) {
      setPanelFeedback(null);
      setShowAddAdvance(initialFocus === 'payment');
      setShowGeoDetails(Boolean(order.courierReadiness && !order.courierReadiness.isReady));
      setAdvSenderPhone(order.customerPhone ?? '');
      setAdvAmountTaka('');
      setAdvTrxId('');
      setAdvNote('');
    }
  }, [order, initialFocus, siteSettings, courierHubProviders]);

  // Smooth scroll to Payment & Courier section if opened directly via payment shortcut
  React.useEffect(() => {
    if (order && (initialFocus === 'payment' || initialFocus === 'courier')) {
      const timer = setTimeout(() => {
        paymentCourierSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 120);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [order?.orderNo, initialFocus]);

  // Auto-suggest official courier URL unless manually overridden
  React.useEffect(() => {
    if (urlManuallyEdited) return;
    if (courierProvider === 'manual') {
      setTrackingUrl('');
      return;
    }
    setTrackingUrl(
      getSuggestedTrackingUrl(courierProvider, trackingCode, consignmentId) ?? ''
    );
  }, [courierProvider, trackingCode, consignmentId, urlManuallyEdited]);

  const orderSubmissions = React.useMemo(() => {
    if (!order?.orderNo) return [];
    return manualPaymentSubmissions
      .filter((s) => s.orderNo.toUpperCase() === order.orderNo!.toUpperCase())
      .sort((a, b) => {
        const tA = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
        const tB = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
        return tB - tA;
      });
  }, [manualPaymentSubmissions, order?.orderNo]);

  const pendingSubmission = React.useMemo(
    () =>
      orderSubmissions.find(
        (s) =>
          s.status === 'pending_verification' ||
          s.status === 'submitted' ||
          s.status === 'under_review'
      ) ?? null,
    [orderSubmissions]
  );

  // Live financial calculation
  const liveSubtotalPoisha = React.useMemo(
    () =>
      items.length > 0
        ? items.reduce(
            (sum, item) => sum + item.quantity * item.unitSalePricePoisha,
            0
          )
        : Math.max(0, Math.round(order?.subtotalPoisha ?? 0)),
    [items, order?.subtotalPoisha]
  );

  const liveDiscountPoisha = tryParseNonNegativeTakaToPoisha(discountTakaInput) ?? 0;
  const liveDeliveryPoisha = tryParseNonNegativeTakaToPoisha(deliveryChargeTakaInput) ?? 0;
  const liveTotalPoisha = Math.max(
    0,
    liveSubtotalPoisha - liveDiscountPoisha + liveDeliveryPoisha
  );
  const verifiedAdvancePoisha = Math.max(
    0,
    Math.round(order?.advancePaidPoisha ?? 0)
  );
  const liveDuePoisha = Math.max(0, liveTotalPoisha - verifiedAdvancePoisha);

  const livePaymentSummary = React.useMemo(
    () =>
      order
        ? computeOrderPaymentSummary(
            {
              ...order,
              totalPayablePoisha: liveTotalPoisha,
              advancePaidPoisha: verifiedAdvancePoisha,
              codCollectablePoisha: liveDuePoisha,
            },
            pendingSubmission
          )
        : null,
    [order, liveTotalPoisha, verifiedAdvancePoisha, liveDuePoisha, pendingSubmission]
  );

  const suggestedOfficialUrl =
    courierProvider !== 'manual'
      ? getSuggestedTrackingUrl(courierProvider, trackingCode, consignmentId)
      : null;
  const trimmedTrackingUrl = trackingUrl.trim();
  const isCustomUrlOverride =
    Boolean(trimmedTrackingUrl) &&
    (courierProvider === 'manual' ||
      trimmedTrackingUrl !== (suggestedOfficialUrl ?? ''));
  const previewTrackingUrl = isSafeHttpUrl(trimmedTrackingUrl)
    ? trimmedTrackingUrl
    : suggestedOfficialUrl;

  const addressQuality = React.useMemo(
    () =>
      evaluateAddressQuality({
        districtId,
        upazilaId,
        streetAddress,
        landmark,
        customerPhone,
      }),
    [districtId, upazilaId, streetAddress, landmark, customerPhone]
  );

  const allowedNextStatuses = React.useMemo(
    () => getAllowedNextStatuses(order?.status),
    [order?.status]
  );

  const isClosedOrder =
    order?.status === 'cancelled' || order?.status === 'returned';
  const canEditCoreOrder = !isVendor && isSuperAdmin && !isClosedOrder;
  const canEditOperations = !isVendor && !isClosedOrder;

  const copyTimerRef = React.useRef<number | null>(null);
  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyText = async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // Ignore clipboard restriction
    }
  };

  // Item handlers
  const handleQuantityChange = (index: number, nextQty: number) => {
    if (nextQty < 1) return;
    setItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              quantity: nextQty,
              lineSubtotalPoisha: nextQty * item.unitSalePricePoisha,
            }
          : item
      )
    );
  };

  const handlePriceChange = (index: number, nextTakaRaw: string) => {
    const parsed = tryParseNonNegativeTakaToPoisha(nextTakaRaw);
    if (parsed === null) return;
    const unitPoisha = parsed;
    setItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              unitSalePricePoisha: unitPoisha,
              lineSubtotalPoisha: item.quantity * unitPoisha,
            }
          : item
      )
    );
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  const handleAddVariant = (variantId: string) => {
    if (!variantId) return;
    // Prevent duplicate variantId: increment quantity if already in order
    const existingIdx = items.findIndex((item) => item.variantId === variantId);
    if (existingIdx >= 0) {
      handleQuantityChange(existingIdx, items[existingIdx].quantity + 1);
      return;
    }
    for (const prod of products) {
      const variant = prod.variants?.find((v) => v.variantId === variantId);
      if (variant) {
        const unitSalePricePoisha = variant.salePricePoisha ?? 0;
        setItems((prev) => [
          ...prev,
          {
            productId: prod.productId ?? '',
            variantId: variant.variantId,
            productNameBn: prod.nameBn ?? 'পণ্য',
            variantTitleBn: variant.titleBn ?? 'ডিফল্ট',
            publicSku: variant.publicSku ?? 'SKU',
            quantity: 1,
            unitSalePricePoisha,
            lineSubtotalPoisha: unitSalePricePoisha,
          },
        ]);
        break;
      }
    }
  };

  const advNoteInputRef = React.useRef<HTMLInputElement | null>(null);
  const [advanceFeedback, setAdvanceFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showCatalogPicker, setShowCatalogPicker] = React.useState(false);

  React.useEffect(() => {
    setAdvanceFeedback(null);
    setShowCatalogPicker(false);
  }, [order?.orderNo]);

  const variantImageMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const prod of products) {
      for (const variant of prod.variants ?? []) {
        map.set(variant.variantId, resolveProductVariantImage(prod, variant));
      }
    }
    return map;
  }, [products]);

  const selectedQuantitiesMap = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of items) {
      map[item.variantId] = (map[item.variantId] ?? 0) + item.quantity;
    }
    return map;
  }, [items]);

  const normalizedFormTrx = normalizeDigits(advTrxId).trim().replace(/\s+/g, '').toUpperCase();
  const matchedFormSubmission = React.useMemo(
    () =>
      normalizedFormTrx.length >= 4
        ? orderSubmissions.find((s) => s.trxId.toUpperCase() === normalizedFormTrx) ?? null
        : null,
    [orderSubmissions, normalizedFormTrx]
  );
  const formRequiresReason =
    !matchedFormSubmission ||
    Boolean(
      currentUsername &&
        matchedFormSubmission.submittedByUsername &&
        matchedFormSubmission.submittedByUsername === currentUsername
    );

  /**
   * এক ধাপে অগ্রিম / বিকাশ যাচাই।
   * একই ডাকে সার্ভার দাবি তৈরি/খুঁজে বের করে যাচাই করে দেয় — তাই "ধাপ ১",
   * "ধাপ ২" বা আলাদা approve বোতামের দরকার নেই।
   */
  const handleVerifyAdvanceForm = async () => {
    if (!order?.orderNo) return;
    setPanelFeedback(null);
    setAdvanceFeedback(null);

    const cleanTrx = normalizeDigits(advTrxId).trim().replace(/\s+/g, '').toUpperCase();
    if (cleanTrx.length < 4) {
      const fb = {
        type: 'error' as const,
        text: bn
          ? 'সঠিক বিকাশ Transaction ID (কমপক্ষে ৪ অক্ষর) লিখুন।'
          : 'Please enter a valid bKash Transaction ID (at least 4 characters).',
      };
      setPanelFeedback(fb);
      setAdvanceFeedback(fb);
      return;
    }

    const trimmedAmt = normalizeDigits(advAmountTaka).trim().replace(/,/g, '');
    const parts = trimmedAmt.split('.');
    const isValidDecimalFormat =
      parts.length <= 2 &&
      parts[0].length > 0 &&
      [...parts[0]].every((ch) => ch >= '0' && ch <= '9') &&
      (parts.length === 1 ||
        (parts[1].length >= 1 &&
          parts[1].length <= 2 &&
          [...parts[1]].every((ch) => ch >= '0' && ch <= '9')));
    const amt = Number(trimmedAmt);
    if (
      !isValidDecimalFormat ||
      !Number.isFinite(amt) ||
      !Number.isSafeInteger(Math.round(amt * 100)) ||
      amt <= 0
    ) {
      const fb = {
        type: 'error' as const,
        text: bn
          ? 'সঠিক অগ্রিম টাকার পরিমাণ লিখুন (যেমন: 150)।'
          : 'Please enter a valid positive advance amount (e.g. 150).',
      };
      setPanelFeedback(fb);
      setAdvanceFeedback(fb);
      return;
    }

    const normPhone = normalizeBdPhone(
      normalizeDigits(advSenderPhone || order.customerPhone || '')
    );
    if (!normPhone) {
      const fb = {
        type: 'error' as const,
        text: bn
          ? 'প্রেরকের সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।'
          : 'Please enter a valid 11-digit sender mobile number (e.g. 017XXXXXXXX).',
      };
      setPanelFeedback(fb);
      setAdvanceFeedback(fb);
      return;
    }

    const trimmedReason = advNote.trim();
    if (formRequiresReason) {
      if (!isSuperAdmin) {
        const fb = {
          type: 'error' as const,
          text: bn
            ? 'মেকার-চেকার নীতির কারণে নতুন TrxID নিজে এন্ট্রি করে একসাথে যাচাই করতে সুপার অ্যাডমিন অনুমতি প্রয়োজন।'
            : 'Due to maker-checker policy, only a Super Admin can enter and verify a new TrxID in one step.',
        };
        setPanelFeedback(fb);
        setAdvanceFeedback(fb);
        return;
      }
      if (trimmedReason.length < 5) {
        const fb = {
          type: 'error' as const,
          text: bn
            ? 'নিজের নতুন এন্ট্রি একসাথে যাচাই করতে "যাচাইয়ের কারণ" ঘরে কমপক্ষে ৫ অক্ষর লিখুন অথবা নিচের যেকোনো দ্রুত কারণ বাটনে ক্লিক করুন।'
            : 'Enter at least 5 characters in the Verification Reason field (or tap a quick preset below) to self-verify a new entry.',
        };
        setPanelFeedback(fb);
        setAdvanceFeedback(fb);
        advNoteInputRef.current?.focus();
        return;
      }
    }

    const duplicateTrxHit = findClientDuplicateBkashTrx(
      allOrders ?? [],
      manualPaymentSubmissions,
      cleanTrx,
      order.orderNo
    );
    if (duplicateTrxHit) {
      const fb = {
        type: 'error' as const,
        text: bn
          ? `ডুপ্লিকেট বিকাশ TrxID: "${duplicateTrxHit.trxId}" ইতোমধ্যে অর্ডার ${duplicateTrxHit.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
          : `Duplicate bKash TrxID: "${duplicateTrxHit.trxId}" is already used on order ${duplicateTrxHit.conflictOrderNo}.`,
      };
      setPanelFeedback(fb);
      setAdvanceFeedback(fb);
      return;
    }

    setIsSubmittingAdvance(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: adminMutationHeaders(),
        body: JSON.stringify({
          operation: 'verify_advance',
          orderNo: order.orderNo,
          trxId: cleanTrx,
          amountTaka: amt,
          senderPhone: normPhone,
          reasonBn: trimmedReason || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        const needsReason = data?.code === 'MAKER_CHECKER';
        const fb = {
          type: 'error' as const,
          text:
            data.errorBn ||
            (bn
              ? 'অগ্রিম যাচাই করা যায়নি।'
              : 'Could not verify the advance payment.'),
        };
        setPanelFeedback(fb);
        setAdvanceFeedback(fb);
        if (needsReason) {
          setShowAddAdvance(true);
          window.setTimeout(() => advNoteInputRef.current?.focus(), 50);
        }
        return;
      }

      const msg = data.alreadyVerified
        ? bn
          ? `এই TrxID (${cleanTrx}) আগেই যাচাই করা হয়েছে — নতুন করে কিছু যোগ হয়নি।`
          : `TrxID (${cleanTrx}) was already verified; nothing changed.`
        : bn
        ? `যাচাই সম্পন্ন: ৳${amt} যোগ হলো। অগ্রিম এখন ${formatPoishaToBdt(
            Number(data.advancePaidPoisha ?? 0),
            locale
          )}, বাকি COD ${formatPoishaToBdt(
            Number(data.codCollectablePoisha ?? 0),
            locale
          )}।`
        : `Verified: ৳${amt} credited. Advance is now ${formatPoishaToBdt(
            Number(data.advancePaidPoisha ?? 0),
            locale
          )}, COD due ${formatPoishaToBdt(
            Number(data.codCollectablePoisha ?? 0),
            locale
          )}.`;
      const okFb = { type: 'success' as const, text: msg };
      setPanelFeedback(okFb);
      setAdvanceFeedback(okFb);
      onFeedback?.(okFb);
      setAdvAmountTaka('');
      setAdvTrxId('');
      setAdvNote('');
      setAdvSenderPhone('');
      setShowAddAdvance(false);
      await onRefreshWorkspace();
    } catch {
      const fb = {
        type: 'error' as const,
        text: bn
          ? 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।'
          : 'Network error while verifying the advance payment.',
      };
      setPanelFeedback(fb);
      setAdvanceFeedback(fb);
    } finally {
      setIsSubmittingAdvance(false);
    }
  };

  /** গ্রাহকের অপেক্ষমাণ বিকাশ দাবি ১ ক্লিকে সরাসরি যাচাই। */
  const handleQuickVerifyPendingClaim = async (sub: PendingMfsSubmissionLike) => {
    if (!order?.orderNo) return;
    setPanelFeedback(null);
    setAdvanceFeedback(null);
    setVerifyingTrx(sub.trxId);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: adminMutationHeaders(),
        body: JSON.stringify({
          operation: 'verify_advance',
          orderNo: order.orderNo,
          trxId: sub.trxId,
          senderPhone: sub.senderPhone || order.customerPhone || undefined,
          reasonBn: bn
            ? `অর্ডার প্যানেল থেকে TrxID ${sub.trxId} যাচাই সম্পন্ন`
            : `Verified TrxID ${sub.trxId} from order details`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        const fb = {
          type: 'error' as const,
          text:
            data.errorBn ||
            (bn
              ? 'এই বিকাশ দাবি যাচাই করা যায়নি।'
              : 'Could not verify this bKash claim.'),
        };
        setPanelFeedback(fb);
        setAdvanceFeedback(fb);
        if (data?.code === 'MAKER_CHECKER') {
          setAdvTrxId(sub.trxId);
          setAdvAmountTaka(poishaToExactTakaString(sub.submittedAmountPoisha ?? 0));
          setAdvSenderPhone(sub.senderPhone ?? '');
          setShowAddAdvance(true);
        }
        return;
      }
      const msg =
        data.messageBn ||
        (bn
          ? `বিকাশ TrxID (${sub.trxId}) সফলভাবে যাচাই হয়েছে।`
          : `bKash TrxID (${sub.trxId}) verified successfully.`);
      const okFb = { type: 'success' as const, text: msg };
      setPanelFeedback(okFb);
      setAdvanceFeedback(okFb);
      onFeedback?.(okFb);
      await onRefreshWorkspace();
    } catch {
      const fb = {
        type: 'error' as const,
        text: bn
          ? 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।'
          : 'Network error while verifying bKash claim.',
      };
      setPanelFeedback(fb);
      setAdvanceFeedback(fb);
    } finally {
      setVerifyingTrx(null);
    }
  };

  /** অপেক্ষমাণ দাবি প্রত্যাখ্যান (এক বোতাম)। */
  const handleRejectAdvance = async (sub: PendingMfsSubmissionLike) => {
    if (!order?.orderNo) return;
    setPanelFeedback(null);
    setVerifyingTrx(sub.trxId);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: adminMutationHeaders(),
        body: JSON.stringify({
          operation: 'review_manual_bkash',
          orderNo: order.orderNo,
          trxId: sub.trxId,
          decision: 'rejected',
          reviewNoteBn: `TrxID ${sub.trxId} বিকাশ স্টেটমেন্টে পাওয়া যায়নি — প্রত্যাখ্যান (${currentUsername ?? 'admin'})।`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPanelFeedback({
          type: 'error',
          text:
            data.errorBn ||
            (bn ? 'প্রত্যাখ্যান করা যায়নি।' : 'Could not reject the claim.'),
        });
        return;
      }
      const msg = bn
        ? `TrxID (${sub.trxId}) প্রত্যাখ্যাত হয়েছে।`
        : `TrxID (${sub.trxId}) rejected.`;
      setPanelFeedback({ type: 'success', text: msg });
      onFeedback?.({ type: 'success', text: msg });
      await onRefreshWorkspace();
    } catch {
      setPanelFeedback({
        type: 'error',
        text: bn ? 'সার্ভারে সংযোগ ব্যর্থ।' : 'Network error while rejecting.',
      });
    } finally {
      setVerifyingTrx(null);
    }
  };

  // Master Save Orchestrator: routes each modified domain cleanly through audited endpoints
  const handleSaveAllChanges = async () => {
    if (!order?.orderNo) return;
    setPanelFeedback(null);

    if (canEditCoreOrder && !normalizeBdPhone(customerPhone)) {
      setPanelFeedback({
        type: 'error',
        text: bn
          ? 'গ্রাহকের ১১ ডিজিটের সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 01712345678)।'
          : 'Please enter a valid 11-digit Bangladeshi phone number.',
      });
      return;
    }

    if (liveTotalPoisha < verifiedAdvancePoisha) {
      setPanelFeedback({
        type: 'error',
        text: bn
          ? 'মোট বিল ইতোমধ্যে যাচাইকৃত অগ্রিমের চেয়ে কম হতে পারবে না।'
          : 'Total payable cannot be less than already verified advance.',
      });
      return;
    }

    const customUrlToPersist = isCustomUrlOverride ? trimmedTrackingUrl : '';
    const trimmedTracking = trackingCode.trim();
    const trimmedCns = consignmentId.trim();
    const trimmedCustomCourier = customCourierName.trim();

    if (trimmedCustomCourier && courierProvider === 'manual' && trimmedCustomCourier.length < 2) {
      setPanelFeedback({
        type: 'error',
        text: bn
          ? 'কাস্টম কুরিয়ারের নাম কমপক্ষে ২ অক্ষরের হতে হবে।'
          : 'Custom courier name must be at least 2 characters.',
      });
      return;
    }

    if (customUrlToPersist && !isSafeHttpUrl(customUrlToPersist)) {
      setPanelFeedback({
        type: 'error',
        text: bn
          ? 'ট্র্যাকিং লিংক অবশ্যই সঠিক http:// বা https:// URL হতে হবে।'
          : 'Tracking URL must be a valid http:// or https:// URL.',
      });
      return;
    }

    const duplicateCourierHit = findClientDuplicateTracking(allOrders ?? [], {
      trackingCode: trimmedTracking,
      consignmentId: trimmedCns,
      excludeOrderNo: order.orderNo,
    });
    if (duplicateCourierHit) {
      setPanelFeedback({
        type: 'error',
        text:
          duplicateCourierHit.field === 'consignmentId'
            ? bn
              ? `ডুপ্লিকেট কনসাইনমেন্ট আইডি: "${duplicateCourierHit.value}" ইতোমধ্যে অর্ডার ${duplicateCourierHit.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
              : `Duplicate Consignment ID: "${duplicateCourierHit.value}" is already used on order ${duplicateCourierHit.conflictOrderNo}.`
            : bn
            ? `ডুপ্লিকেট ট্র্যাকিং কোড: "${duplicateCourierHit.value}" ইতোমধ্যে অর্ডার ${duplicateCourierHit.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
            : `Duplicate Tracking Code: "${duplicateCourierHit.value}" is already used on order ${duplicateCourierHit.conflictOrderNo}.`,
      });
      return;
    }

    if (trimmedTracking) {
      const dispatchCheck = validateDispatchInput({
        courierProvider,
        customCourierName: trimmedCustomCourier,
        trackingCode: trimmedTracking,
        consignmentId: trimmedCns,
        customTrackingUrl: customUrlToPersist,
        requireTracking: true,
      });
      if (!dispatchCheck.valid) {
        setPanelFeedback({
          type: 'error',
          text: bn
            ? dispatchCheck.errorBn ?? 'কুরিয়ার ও ট্র্যাকিং তথ্য সঠিক নয়।'
            : dispatchCheck.errorEn ?? 'Invalid courier & tracking info.',
        });
        return;
      }
    }

    const initialProvider = resolveOrderDefaultActiveCourier(order, courierHubProviders);
    const initialCustomCourier = (order.customCourierName ?? '').trim();
    const initialTracking = (order.trackingCode ?? '').trim();
    const initialCns = (order.consignmentId ?? '').trim();
    const initialCustomUrl = (order.customTrackingUrl ?? '').trim();
    const initialCallStatus = order.callStatus ?? 'pending';
    const initialCallNote = (order.callStatusNote ?? '').trim();

    const courierTrackingChanged =
      courierProvider !== initialProvider ||
      trimmedCustomCourier !== initialCustomCourier ||
      trimmedTracking !== initialTracking ||
      trimmedCns !== initialCns ||
      customUrlToPersist !== initialCustomUrl;

    const callChanged =
      callStatus !== initialCallStatus ||
      callStatusNote.trim() !== initialCallNote;

    const statusChanged = orderStatus !== (order.status ?? 'pending_confirmation');

    setIsSaving(true);
    try {
      const completedSteps: string[] = [];

      // Step 1: Core order details (Customer, Address, Items, Discount, Delivery, Geo, Notes)
      if (canEditCoreOrder) {
        const corePayload = {
          operation: 'update_full_order' as const,
          orderNo: order.orderNo,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          divisionId,
          districtId,
          upazilaId,
          streetAddress: streetAddress.trim(),
          landmark: landmark.trim(),
          postCode: postCode.trim() || undefined,
          postOffice: postOffice.trim() || undefined,
          recipientCity: recipientCity.trim() || undefined,
          recipientZone: recipientZone.trim() || undefined,
          recipientArea: recipientArea.trim() || undefined,
          pathaoStoreName: pathaoStoreName.trim() || undefined,
          pathaoItemType,
          totalWeightGrams,
          bdPostServiceType,
          specialInstruction: specialInstruction.trim(),
          items:
            items.length > 0
              ? items.map((i) => ({
                  productId: i.productId || undefined,
                  variantId: i.variantId,
                  quantity: i.quantity,
                  unitSalePricePoisha: i.unitSalePricePoisha,
                }))
              : undefined,
          discountPoisha: liveDiscountPoisha,
          deliveryChargePoisha: liveDeliveryPoisha,
          // Keep current server workflow fields intact so audited transitions below handle them cleanly
          advancePaidPoisha: verifiedAdvancePoisha,
          paymentMethod,
          paymentStatus: order.paymentStatus ?? 'unpaid',
          manualPaymentTrxId: order.manualPaymentTrxId ?? null,
          courierProvider,
          customCourierName:
            courierProvider === 'manual' ? trimmedCustomCourier || null : null,
          customTrackingUrl: customUrlToPersist || null,
          consignmentId: order.consignmentId ?? null,
          trackingCode: order.trackingCode ?? null,
          status: order.status ?? 'pending_confirmation',
          source: orderSource,
          callStatus: initialCallStatus,
          internalStaffNote: staffNote.trim(),
          addressOverrideReason: overrideReason.trim() || undefined,
        };

        const res = await fetch('/api/admin/workspace', {
          method: 'POST',
          headers: adminMutationHeaders(),
          body: JSON.stringify(corePayload),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setPanelFeedback({
            type: 'error',
            text:
              data.errorBn ||
              (bn
                ? 'অর্ডারের মূল তথ্য সংরক্ষণ করা যায়নি।'
                : 'Could not save order details.'),
          });
          return;
        }
        completedSteps.push(bn ? 'অর্ডার তথ্য' : 'order details');
      } else if (canEditOperations) {
        // Non-super-admin staff: update courier meta + staff note
        const metaRes = await fetch('/api/admin/workspace', {
          method: 'POST',
          headers: adminMutationHeaders(),
          body: JSON.stringify({
            operation: 'update_order_courier_meta',
            orderNo: order.orderNo,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            divisionId,
            districtId,
            upazilaId,
            streetAddress: streetAddress.trim(),
            landmark: landmark.trim(),
            postCode: postCode.trim() || undefined,
            postOffice: postOffice.trim() || undefined,
            recipientCity: recipientCity.trim() || undefined,
            recipientZone: recipientZone.trim() || undefined,
            recipientArea: recipientArea.trim() || undefined,
            pathaoStoreName: pathaoStoreName.trim() || undefined,
            pathaoItemType,
            totalWeightGrams,
            bdPostServiceType,
            specialInstruction: specialInstruction.trim(),
            courierProvider,
            customCourierName:
              courierProvider === 'manual' ? trimmedCustomCourier || null : null,
            customTrackingUrl: customUrlToPersist || null,
            autoSyncGeo: false,
          }),
        });
        const metaData = await metaRes.json();
        if (!metaRes.ok || !metaData.success) {
          setPanelFeedback({
            type: 'error',
            text:
              metaData.errorBn ||
              (bn
                ? 'কুরিয়ার ও ঠিকানা তথ্য সংরক্ষণ করা যায়নি।'
                : 'Could not save courier & address info.'),
          });
          return;
        }
        if (staffNote.trim() !== (order.internalStaffNote ?? '').trim()) {
          const noteRes = await fetch('/api/admin/workspace', {
            method: 'POST',
            headers: adminMutationHeaders(),
            body: JSON.stringify({
              operation: 'order_grid_action',
              orderNos: [order.orderNo],
              actionType: 'add_staff_note',
              staffNote: staffNote.trim(),
            }),
          });
          const noteData = (await noteRes.json().catch(() => ({}))) as {
            success?: boolean;
            errorBn?: string;
            results?: Array<{ ok: boolean; messageBn?: string }>;
          };
          if (!noteRes.ok || !noteData.success) {
            setPanelFeedback({
              type: 'error',
              text:
                noteData.errorBn ||
                noteData.results?.[0]?.messageBn ||
                (bn
                  ? 'স্টাফ নোট সংরক্ষণ করা যায়নি।'
                  : 'Could not save staff note.'),
            });
            return;
          }
        }
        completedSteps.push(bn ? 'কুরিয়ার ও নোট' : 'courier & notes');
      }

      // Step 2: Attach/Update Courier Tracking (must happen BEFORE moving packed -> shipped)
      if (canEditOperations && courierTrackingChanged && trimmedTracking) {
        const trackRes = await fetch('/api/admin/workspace', {
          method: 'POST',
          headers: adminMutationHeaders(),
          body: JSON.stringify({
            operation: 'order_grid_action',
            orderNos: [order.orderNo],
            actionType: 'attach_tracking',
            courierProvider,
            customCourierName:
              courierProvider === 'manual' ? trimmedCustomCourier : null,
            trackingCode: trimmedTracking,
            consignmentId: trimmedCns || undefined,
            customTrackingUrl: customUrlToPersist || null,
          }),
        });
        const trackData = await trackRes.json();
        const firstTrackResult = trackData?.results?.[0];
        if (!trackRes.ok || !trackData.success || (firstTrackResult && !firstTrackResult.ok)) {
          setPanelFeedback({
            type: 'error',
            text:
              firstTrackResult?.messageBn ||
              trackData.errorBn ||
              (bn
                ? 'কুরিয়ার ট্র্যাকিং সংরক্ষণ করা যায়নি।'
                : 'Could not save courier tracking.'),
          });
          await onRefreshWorkspace();
          return;
        }
        completedSteps.push(bn ? 'কুরিয়ার ট্র্যাকিং' : 'courier tracking');
      }

      // Step 3: Call Outcome Logging
      let statusAfterCall: OrderStatus = order.status ?? 'pending_confirmation';
      if (canEditOperations && callChanged && callStatus !== 'pending') {
        const callRes = await fetch('/api/admin/workspace', {
          method: 'POST',
          headers: adminMutationHeaders(),
          body: JSON.stringify({
            operation: 'order_grid_action',
            orderNos: [order.orderNo],
            actionType: 'log_call_status',
            callStatus,
            callStatusNote: callStatusNote.trim() || undefined,
            staffNote: staffNote.trim() || undefined,
          }),
        });
        const callData = await callRes.json();
        const firstCallResult = callData?.results?.[0];
        if (!callRes.ok || !callData.success || (firstCallResult && !firstCallResult.ok)) {
          setPanelFeedback({
            type: 'error',
            text:
              firstCallResult?.messageBn ||
              callData.errorBn ||
              (bn ? 'কল স্ট্যাটাস সংরক্ষণ করা যায়নি।' : 'Could not log call status.'),
          });
          await onRefreshWorkspace();
          return;
        }
        if (callStatus === 'confirmed_yes' && statusAfterCall === 'pending_confirmation') {
          statusAfterCall = 'confirmed';
        } else if (callStatus === 'cancelled_no') {
          statusAfterCall = 'cancelled';
        }
        completedSteps.push(bn ? 'কল ফলাফল' : 'call outcome');
      }

      // Step 4: Order Status Transition (if still different from target)
      if (canEditOperations && statusChanged && orderStatus !== statusAfterCall) {
        const stRes = await fetch('/api/admin/workspace', {
          method: 'POST',
          headers: adminMutationHeaders(),
          body: JSON.stringify({
            operation: 'order_grid_action',
            orderNos: [order.orderNo],
            actionType: 'update_status',
            newStatus: orderStatus,
            staffNote: staffNote.trim() || undefined,
          }),
        });
        const stData = await stRes.json();
        const firstStResult = stData?.results?.[0];
        if (!stRes.ok || !stData.success || (firstStResult && !firstStResult.ok)) {
          setPanelFeedback({
            type: 'error',
            text:
              firstStResult?.messageBn ||
              stData.errorBn ||
              (bn
                ? 'অর্ডার স্ট্যাটাস পরিবর্তন করা যায়নি।'
                : 'Could not update order status.'),
          });
          await onRefreshWorkspace();
          return;
        }
        completedSteps.push(bn ? 'অর্ডার স্ট্যাটাস' : 'order status');
      }

      const successText = bn
        ? `${order.orderNo}: সব পরিবর্তন (${completedSteps.join(', ')}) সফলভাবে সংরক্ষিত হয়েছে।`
        : `${order.orderNo}: saved changes (${completedSteps.join(', ')}).`;
      setPanelFeedback({ type: 'success', text: successText });
      onFeedback?.({ type: 'success', text: successText });
      await onRefreshWorkspace();
    } catch {
      setPanelFeedback({
        type: 'error',
        text: bn
          ? 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
          : 'Failed to connect to server.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const customerTrackingLink = order ? getOrderStatusUrl(order) : undefined;
  const currentStatusMeta = order?.status ? ORDER_STATUS_META[order.status] : null;
  const paymentStatusLabel =
    PAYMENT_STATUS_LABELS[order?.paymentStatus ?? 'unpaid'] ??
    PAYMENT_STATUS_LABELS.unpaid;
  const bdCarrier = detectBdCarrier(customerPhone);

  return (
    <ResponsiveSheet
      open={Boolean(order)}
      onOpenChange={(open) => {
        if (!open && !isSaving) onClose();
      }}
      size="wide"
      title={
        order?.orderNo
          ? bn
            ? `অর্ডার ডিটেইলস ও এডিটর — ${order.orderNo}`
            : `Order Details & Editor — ${order.orderNo}`
          : bn
          ? 'অর্ডার ডিটেইলস'
          : 'Order Details'
      }
      description={
        order
          ? `${formatDateTime(order.createdAt, locale)} · ${
              currentStatusMeta
                ? bn
                  ? currentStatusMeta.bn
                  : currentStatusMeta.en
                : order.status
            } · ${bn ? 'কল' : 'Calls'}: ${formatLocaleNumber(
              order.callAttempts ?? 0,
              locale
            )}`
          : undefined
      }
      footer={
        order && (
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono tabular-nums">
              <span className="text-muted">
                {bn ? 'মোট:' : 'Total:'}{' '}
                <strong className="text-ink">
                  {formatPoishaToBdt(liveTotalPoisha, locale)}
                </strong>
              </span>
              <span className="text-muted">
                {bn ? 'অগ্রিম:' : 'Paid:'}{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {formatPoishaToBdt(verifiedAdvancePoisha, locale)}
                </strong>
              </span>
              <span className="text-muted">
                {bn ? 'বাকি (COD):' : 'Due:'}{' '}
                <strong className="text-ink">
                  {liveDuePoisha === 0
                    ? bn
                      ? 'পরিশোধিত'
                      : 'Paid'
                    : formatPoishaToBdt(liveDuePoisha, locale)}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                className="min-h-[44px] px-3.5 py-1.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink hover:bg-surface font-medium cursor-pointer disabled:opacity-50"
              >
                {bn ? 'বন্ধ করুন' : 'Close'}
              </button>
              {canEditOperations && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSaveAllChanges()}
                  className="min-h-[44px] px-4 py-1.5 rounded-[var(--radius-sm)] bg-ink text-bg hover:opacity-90 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isSaving ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>{bn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {bn ? 'সব পরিবর্তন সংরক্ষণ করুন' : 'Save All Changes'}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )
      }
    >
      {order && livePaymentSummary && (
        <div className="space-y-5 text-xs sm:text-[13px]">
          {/* Top Quick Action Bar + 4-Metric Financial Snapshot */}
          <div className="overflow-hidden rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-muted">
                <span className="font-mono font-bold text-base text-ink break-all">
                  {order.orderNo}
                </span>
                <span aria-hidden="true">·</span>
                <span>{orderSource}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {bn ? paymentStatusLabel.bn : paymentStatusLabel.en}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  {bn ? 'রিস্ক' : 'Risk'}: {order.riskScore ?? 0}
                </span>
              </div>

              {/* Direct Call, Message, Print actions right inside Details */}
              <div className="flex flex-wrap items-center gap-2">
                {!isVendor && order.customerPhone && (
                  <a
                    href={`tel:${order.customerPhone}`}
                    onClick={() => {
                      if (order.orderNo) onLogCall(order.orderNo);
                    }}
                    className="min-h-[44px] px-3 py-1.5 rounded-lg border border-border bg-bg text-ink hover:border-ink inline-flex items-center gap-1.5 font-medium whitespace-nowrap"
                  >
                    <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{bn ? 'কল' : 'Call'}</span>
                  </a>
                )}
                {!isVendor && (
                  <button
                    type="button"
                    onClick={() => onOpenMessage(order)}
                    className="min-h-[44px] px-3 py-1.5 rounded-lg border border-border bg-bg text-ink hover:border-ink inline-flex items-center gap-1.5 font-medium cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{bn ? 'মেসেজ' : 'Message'}</span>
                  </button>
                )}
                {order.orderNo && (
                  <button
                    type="button"
                    onClick={() => onOpenPrint(order.orderNo!)}
                    className="min-h-[44px] px-3 py-1.5 rounded-lg border border-border bg-bg text-ink hover:border-ink inline-flex items-center gap-1.5 font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{bn ? 'প্রিন্ট' : 'Print'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-border/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted inline-flex items-center gap-1">
                  <span>{bn ? 'আর্থিক সারসংক্ষেপ' : 'Financial summary'}</span>
                  <FunctionInfoBadge
                    locale={locale}
                    titleBn="অর্ডারের আর্থিক হিসাব"
                    termEn="Order Math"
                    explanationBn="পণ্য সাবটোটাল + ডেলিভারি চার্জ − ডিসকাউন্ট = মোট বিল। শুধুমাত্র যাচাইকৃত (Verified) বিকাশ/অগ্রিম মোট বিল থেকে বাদ গিয়ে কুরিয়ারের আদায়যোগ্য COD হিসাব হয়।"
                    explanationEn="Item Subtotal + Delivery Charge - Discount = Total Payable. Only verified advance payments deduct from Total Payable to calculate courier collectable COD."
                    formula="Due COD = max(0, (Subtotal + Delivery − Discount) − Verified Advance)"
                    impactBn="পেন্ডিং দাবি যাচাই না হওয়া পর্যন্ত COD থেকে বাদ পড়ে না — ফলে ভুয়া TrxID দিয়ে কম COD আদায়ের ঝুঁকি থাকে না।"
                    impactEn="Pending claims are never deducted from COD until verified, preventing uncollected revenue from fake TrxIDs."
                  />
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono tabular-nums">
                <div className="min-w-0 rounded-lg border border-border/70 bg-bg p-3">
                  <span className="block font-sans text-[11px] text-muted">
                    {bn ? 'মোট বিল' : 'Total Payable'}
                  </span>
                  <span className="text-base font-bold text-ink">
                    {formatPoishaToBdt(liveTotalPoisha, locale)}
                  </span>
                </div>
                <div className="min-w-0 rounded-lg border border-border/70 bg-bg p-3">
                  <span className="block font-sans text-[11px] text-muted">
                    {bn ? 'যাচাইকৃত অগ্রিম' : 'Verified Advance'}
                  </span>
                  <span className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                    {formatPoishaToBdt(verifiedAdvancePoisha, locale)}
                  </span>
                </div>
                <div className="min-w-0 rounded-lg border border-border/70 bg-bg p-3">
                  <span className="block font-sans text-[11px] text-muted">
                    {bn ? 'বাকি (COD)' : 'Due (COD)'}
                  </span>
                  <span className="text-base font-bold text-ink">
                    {liveDuePoisha === 0
                      ? bn
                        ? 'পরিশোধিত (৳০)'
                        : 'Paid (৳0)'
                      : formatPoishaToBdt(liveDuePoisha, locale)}
                  </span>
                </div>
                <div className="min-w-0 rounded-lg border border-border/70 bg-bg p-3">
                  <span className="block font-sans text-[11px] text-muted">
                    {bn ? 'পেন্ডিং দাবি' : 'Pending Claim'}
                  </span>
                  <span
                    className={`text-base font-bold ${
                      livePaymentSummary.pendingClaimPoisha > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-muted'
                    }`}
                  >
                    {livePaymentSummary.pendingClaimPoisha > 0
                      ? formatPoishaToBdt(livePaymentSummary.pendingClaimPoisha, locale)
                      : bn
                      ? 'নেই'
                      : 'None'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <nav aria-label={bn ? 'অর্ডারের বিভাগ' : 'Order detail sections'} className="rounded-xl border border-border bg-surface p-3 sm:p-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{bn ? 'দ্রুত দেখুন' : 'Jump to section'}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { ref: paymentCourierSectionRef, icon: Wallet, label: bn ? 'পেমেন্ট ও কুরিয়ার' : 'Payment & courier' },
                { ref: customerSectionRef, icon: MapPin, label: bn ? 'গ্রাহক ও ঠিকানা' : 'Customer & address' },
                { ref: itemsSectionRef, icon: Package, label: bn ? 'পণ্য' : 'Items' },
                { ref: statusSectionRef, icon: PhoneCall, label: bn ? 'কল ও স্ট্যাটাস' : 'Calls & status' },
              ].map(({ ref, icon: Icon, label }) => (
                <button key={label} type="button" onClick={() => goToSection(ref)} className="flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-bg px-3 py-2 text-left font-semibold text-ink transition-colors hover:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                  <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" /> <span>{label}</span>
                </button>
              ))}
            </div>
          </nav>

          {/* Inline Feedback Banner inside Details Panel */}
          {panelFeedback && (
            <div
              role={panelFeedback.type === 'error' ? 'alert' : 'status'}
              className={`p-3 rounded-[var(--radius-sm)] border flex items-start justify-between gap-2 text-xs font-medium ${
                panelFeedback.type === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              }`}
            >
              <span>{panelFeedback.text}</span>
              <button
                type="button"
                onClick={() => setPanelFeedback(null)}
                aria-label={bn ? 'বার্তা বন্ধ করুন' : 'Dismiss'}
                className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {isClosedOrder && (
            <div className="p-3 rounded-[var(--radius-sm)] border border-border bg-surface text-muted text-xs">
              {bn
                ? 'এই অর্ডারটি বাতিল বা রিটার্ন সম্পন্ন অবস্থায় আছে, তাই তথ্য রিড-অনলি হিসেবে দেখানো হচ্ছে।'
                : 'This order is cancelled or returned and is shown in read-only mode.'}
            </div>
          )}

          {/* =================================================================
              SECTION 1: MERGED PAYMENT/ADVANCE & COURIER/TRACKING HUB
             ================================================================= */}
          <section
            ref={paymentCourierSectionRef}
            tabIndex={-1}
            className="scroll-mt-4 rounded-xl border border-border bg-surface p-4 shadow-sm outline-none sm:p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <h3 className="flex items-center gap-2 text-base font-bold text-ink">
                <Wallet className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {bn
                    ? '১. পেমেন্ট, অগ্রিম ও কুরিয়ার হাব'
                    : '1. Payment, Advance & Courier Hub'}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="পেমেন্ট, বিকাশ যাচাই ও কুরিয়ার হাব"
                  termEn="Payment & Courier Hub"
                  explanationBn="এই অংশে অর্ডারের ডিসকাউন্ট, ডেলিভারি চার্জ, পেমেন্ট মেথড, ম্যানুয়াল বিকাশ/অগ্রিম যাচাই এবং কুরিয়ার ট্র্যাকিং একসাথে পরিচালনা করা যায়।"
                  explanationEn="Manage discount, delivery charge, payment method, manual bKash advance verification, and courier tracking in one place."
                  impactBn="বিকাশ যাচাইয়ের সাথে সাথেই বাকি COD আপডেট হয় এবং সেই সঠিক COD কুরিয়ার স্লিপ ও CSV-তে চলে যায়।"
                  impactEn="Verifying bKash immediately updates COD due so courier slips and CSV exports carry the exact collectable amount."
                />
              </h3>
              <span className="text-[11px] text-muted">
                {bn
                  ? 'অগ্রিম হিস্ট্রি ও এক-ধাপ যাচাই, সাথে কুরিয়ার ও ট্র্যাকিং'
                  : 'Advance ledger with one-step verify + courier & tracking'}
              </span>
            </div>

            {/* Part A: Payment & Advance Ledger */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
                  <span>{bn ? 'পেমেন্ট ও অগ্রিম হিসাব' : 'Payment & Advance Accounting'}</span>
                  <FunctionInfoBadge
                    locale={locale}
                    titleBn="বিকাশ / অগ্রিম যাচাই করার নিয়ম"
                    termEn="How to Verify bKash"
                    explanationBn="১) গ্রাহক আগে থেকেই TrxID দিলে নিচের হিস্ট্রিতে 'সরাসরি যাচাই করুন' বাটনে ১ ক্লিকেই ভেরিফাই করুন (টাকা কম-বেশি হলে 'পরিমাণ এডিট' ব্যবহার করুন)। ২) নিজে নতুন TrxID যোগ করতে '+ বিকাশ / অগ্রিম যাচাই' খুলে টাকা, TrxID, প্রেরকের ১১-ডিজিট নম্বর এবং যাচাইয়ের কারণ (কমপক্ষে ৫ অক্ষর) লিখে সাবমিট করুন।"
                    explanationEn="1) For a customer-submitted claim, click 'Verify Now' in the history list below (or 'Edit Amount' if the bKash statement differs). 2) For a new operator-entered TrxID, open '+ Verify bKash / Advance', fill amount, TrxID, 11-digit sender phone, and a 5+ character reason (maker-checker rule)."
                    formula="New Advance ≤ Due COD · Same TrxID cannot be credited twice"
                    impactBn="ভেরিফাই হলে অডিট লগ সংরক্ষিত হয়, COD কমে যায় এবং অর্ডারের পেমেন্ট স্ট্যাটাস স্বয়ংক্রিয়ভাবে আপডেট হয়।"
                    impactEn="Verification writes an immutable audit entry, deducts COD due, and updates order payment status automatically."
                  />
                </h4>
                {canEditOperations && liveDuePoisha > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddAdvance((prev) => !prev);
                      setAdvanceFeedback(null);
                    }}
                    className="min-h-[36px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-ink bg-bg text-ink hover:bg-ink hover:text-bg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {showAddAdvance
                      ? bn
                        ? 'এন্ট্রি ফর্ম বন্ধ করুন'
                        : 'Hide Advance Form'
                      : bn
                      ? '+ বিকাশ / অগ্রিম যাচাই'
                      : '+ Verify bKash / Advance'}
                  </button>
                )}
              </div>

              {advanceFeedback && (
                <div
                  role={advanceFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`p-2.5 rounded-[var(--radius-sm)] border flex items-start justify-between gap-2 text-xs font-medium ${
                    advanceFeedback.type === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400'
                      : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  <span>{advanceFeedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setAdvanceFeedback(null)}
                    aria-label={bn ? 'বার্তা বন্ধ করুন' : 'Dismiss'}
                    className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Editable Billing Controls: Discount, Delivery Charge, Payment Method */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="order-edit-discount"
                    className="block text-[11px] font-semibold text-ink"
                  >
                    {bn ? 'বিশেষ ছাড় / ডিসকাউন্ট (৳)' : 'Special Discount (৳)'}
                  </label>
                  <input
                    id="order-edit-discount"
                    type="text"
                    inputMode="decimal"
                    disabled={!canEditCoreOrder}
                    value={discountTakaInput}
                    onChange={(e) => setDiscountTakaInput(e.target.value)}
                    className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono font-semibold text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="order-edit-delivery"
                    className="block text-[11px] font-semibold text-ink"
                  >
                    {bn ? 'ডেলিভারি চার্জ (৳)' : 'Delivery Charge (৳)'}
                  </label>
                  <input
                    id="order-edit-delivery"
                    type="text"
                    inputMode="decimal"
                    disabled={!canEditCoreOrder}
                    value={deliveryChargeTakaInput}
                    onChange={(e) => setDeliveryChargeTakaInput(e.target.value)}
                    className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono font-semibold text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                  />
                  {canEditCoreOrder && (
                    <div className="flex items-center gap-1 pt-0.5">
                      {[
                        { label: bn ? 'ফ্রি ৳০' : 'Free ৳0', val: 0 },
                        { label: bn ? 'ঢাকা ৳৭০' : 'Dhaka ৳70', val: 70 },
                        { label: bn ? 'বাইরে ৳১২০' : 'Outside ৳120', val: 120 },
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => setDeliveryChargeTakaInput(String(preset.val))}
                          className="px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-bg text-[10px] text-muted hover:text-ink hover:border-ink cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="order-edit-payment-method"
                    className="block text-[11px] font-semibold text-ink"
                  >
                    {bn ? 'পেমেন্ট মেথড' : 'Payment Method'}
                  </label>
                  <select
                    id="order-edit-payment-method"
                    disabled={!canEditCoreOrder}
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as PaymentMethod)
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                  >
                    <option value="cod">
                      {bn ? 'ক্যাশ অন ডেলিভারি (COD)' : 'Cash on Delivery (COD)'}
                    </option>
                    <option value="bkash_manual">
                      {bn ? 'বিকাশ ম্যানুয়াল (bKash)' : 'bKash Manual'}
                    </option>
                  </select>
                </div>
              </div>

              {/* Step 1: Inline Advance Entry Form */}
              {showAddAdvance && canEditOperations && (
                <div className="p-3.5 border border-ink/35 rounded-[var(--radius-sm)] bg-surface space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-ink text-xs inline-flex items-center gap-1.5">
                        <span>
                          {bn
                            ? 'বিকাশ / Personal Send যাচাই — এক ধাপে'
                            : 'bKash / Personal Send Verification — One Step'}
                        </span>
                        <FunctionInfoBadge
                          locale={locale}
                          titleBn="এক-ধাপে বিকাশ যাচাই ফর্ম"
                          termEn="One-Step Verify"
                          explanationBn="টাকা (ইংরেজি বা বাংলা সংখ্যা), বিকাশ TrxID ও প্রেরকের ১১ ডিজিটের মোবাইল নম্বর দিন। একই TrxID অন্য কোনো অর্ডারে থাকলে সিস্টেম স্বয়ংক্রিয়ভাবে ব্লক করবে। নতুন TrxID নিজে এন্ট্রি করলে 'যাচাইয়ের কারণ' (কমপক্ষে ৫ অক্ষর) বাধ্যতামূলক।"
                          explanationEn="Enter amount, bKash TrxID, and 11-digit sender phone. Duplicate TrxIDs already used on another order are automatically blocked. When entering a brand-new TrxID yourself, a 5+ character reason is required."
                        />
                      </p>
                      <p className="text-[11px] text-muted">
                        {bn
                          ? 'Personal Send Money বা মার্চেন্ট পেমেন্ট — TrxID ও ১১-ডিজিট নম্বর মিলিয়ে যোগ করুন।'
                          : 'Personal Send Money or Merchant payment — verify TrxID and 11-digit sender phone.'}
                      </p>
                    </div>
                    <span className="text-[11px] text-muted font-mono tabular-nums">
                      {bn ? 'সর্বোচ্চ বকেয়া:' : 'Max due:'}{' '}
                      <strong className="text-ink">{formatPoishaToBdt(liveDuePoisha, locale)}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label
                        htmlFor="adv-amount"
                        className="block text-[11px] font-medium text-ink"
                      >
                        {bn ? 'অগ্রিম পরিমাণ (৳) *' : 'Advance Amount (৳) *'}
                      </label>
                      <input
                        id="adv-amount"
                        type="text"
                        inputMode="decimal"
                        value={advAmountTaka}
                        onChange={(e) => setAdvAmountTaka(e.target.value)}
                        placeholder={bn ? 'যেমন: 150' : 'e.g. 150'}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink font-mono text-base md:text-xs tabular-nums focus:outline-none focus:border-ink"
                      />
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {[150, 200, 500]
                          .filter((amt) => amt * 100 <= liveDuePoisha)
                          .map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setAdvAmountTaka(String(amt))}
                              className="px-2 py-1 rounded-[var(--radius-sm)] border border-border bg-bg text-[10px] font-mono text-muted hover:text-ink hover:border-ink cursor-pointer"
                            >
                              ৳{amt}
                            </button>
                          ))}
                        {liveDuePoisha > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setAdvAmountTaka(String(Number((liveDuePoisha / 100).toFixed(2))))
                            }
                            className="px-2 py-1 rounded-[var(--radius-sm)] border border-border bg-bg text-[10px] text-muted hover:text-ink hover:border-ink cursor-pointer"
                          >
                            {bn ? 'সম্পূর্ণ বাকি' : 'Full due'}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="adv-trx"
                        className="block text-[11px] font-medium text-ink"
                      >
                        {bn ? 'বিকাশ TrxID *' : 'bKash TrxID *'}
                      </label>
                      <input
                        id="adv-trx"
                        type="text"
                        value={advTrxId}
                        onChange={(e) => setAdvTrxId(e.target.value.toUpperCase())}
                        placeholder="BL8K9M2P10"
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink font-mono text-base md:text-xs focus:outline-none focus:border-ink"
                      />
                      {(() => {
                        const dupHit = findClientDuplicateBkashTrx(
                          allOrders ?? [],
                          manualPaymentSubmissions,
                          advTrxId,
                          order.orderNo
                        );
                        if (!dupHit) return null;
                        return (
                          <p
                            role="alert"
                            className="text-[11px] font-semibold text-rose-700 dark:text-rose-400"
                          >
                            {bn
                              ? `ডুপ্লিকেট TrxID — ইতোমধ্যে অর্ডার ${dupHit.conflictOrderNo}-এ ব্যবহৃত।`
                              : `Duplicate TrxID — already used on ${dupHit.conflictOrderNo}.`}
                          </p>
                        );
                      })()}
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="adv-phone"
                        className="block text-[11px] font-medium text-ink"
                      >
                        {bn ? 'প্রেরকের ১১-ডিজিট নম্বর *' : 'Sender 11-Digit Phone *'}
                      </label>
                      <input
                        id="adv-phone"
                        type="tel"
                        inputMode="tel"
                        value={advSenderPhone}
                        onChange={(e) => setAdvSenderPhone(e.target.value)}
                        placeholder={order.customerPhone || '017XXXXXXXX'}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink font-mono text-base md:text-xs focus:outline-none focus:border-ink"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="adv-note"
                      className="block text-[11px] font-medium text-ink"
                    >
                      {formRequiresReason
                        ? bn
                          ? 'যাচাইয়ের কারণ (নতুন/নিজের এন্ট্রির জন্য বাধ্যতামূলক, কমপক্ষে ৫ অক্ষর) *'
                          : 'Verification Reason (Required for new/own entry, min 5 chars) *'
                        : bn
                          ? 'যাচাইয়ের নোট (ঐচ্ছিক)'
                          : 'Verification Note (Optional)'}
                    </label>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        ref={advNoteInputRef}
                        id="adv-note"
                        type="text"
                        value={advNote}
                        onChange={(e) => setAdvNote(e.target.value)}
                        placeholder={
                          bn
                            ? 'যেমন: বিকাশ SMS ও স্টেটমেন্টে লেনদেন মিলেছে'
                            : 'e.g. Matched in bKash SMS and statement'
                        }
                        className="flex-1 min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink text-base md:text-xs focus:outline-none focus:border-ink"
                      />
                      <button
                        type="button"
                        disabled={isSubmittingAdvance}
                        onClick={() => void handleVerifyAdvanceForm()}
                        className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-[var(--radius-sm)] bg-ink text-bg hover:opacity-90 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {isSubmittingAdvance && (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        )}
                        <span>
                          {bn ? 'যাচাই করে যোগ করুন' : 'Verify & Add'}
                        </span>
                      </button>
                    </div>
                    {formRequiresReason && isSuperAdmin && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] text-muted">
                          {bn ? 'দ্রুত কারণ:' : 'Quick reason:'}
                        </span>
                        {(bn
                          ? [
                              'বিকাশ SMS ও স্টেটমেন্টে লেনদেন মিলেছে',
                              'বিকাশ অ্যাপ ইনবক্সে টাকা রিসিভ নিশ্চিত',
                              'গ্রাহকের ফোনে নিশ্চিত + স্টেটমেন্ট মিল',
                            ]
                          : [
                              'Matched in bKash SMS and statement',
                              'Confirmed received in bKash app inbox',
                              'Verified via customer call & statement',
                            ]
                        ).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setAdvNote(preset);
                              setAdvanceFeedback(null);
                            }}
                            className={`px-2 py-1 rounded-[var(--radius-sm)] border text-[10px] transition-colors cursor-pointer ${
                              advNote.trim() === preset
                                ? 'bg-ink text-bg border-ink font-semibold'
                                : 'bg-bg text-muted border-border hover:text-ink hover:border-ink'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-muted">
                    {bn
                      ? 'বিকাশ স্টেটমেন্টে লেনদেন মিলিয়ে "যাচাই করে যোগ করুন" চাপুন — অগ্রিম সাথে সাথেই COD থেকে বাদ যাবে। মেকার-চেকার নীতি অনুযায়ী নতুন এন্ট্রি নিজে যাচাই করলে কারণ লেখা আবশ্যক।'
                      : 'Match the transaction in your bKash statement and click "Verify & Add" — the advance is deducted from COD immediately. A reason is required for self-entered transactions under maker-checker policy.'}
                  </p>
                </div>
              )}

              {/* Advance Payment History Ledger (How much, How, When, Sender, Verification) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-muted">
                    {bn
                      ? 'অগ্রিম পেমেন্ট হিস্ট্রি (কত টাকা · চ্যানেল · TrxID · যাচাই)'
                      : 'Advance Payment History (Amount · Channel · TrxID · Verification)'}
                  </span>
                  <span className="font-mono text-[11px] text-muted tabular-nums">
                    {formatLocaleNumber(orderSubmissions.length, locale)}{' '}
                    {bn ? 'টি রেকর্ড' : 'records'}
                  </span>
                </div>

                {orderSubmissions.length === 0 ? (
                  <div className="space-y-2">
                    <div className="py-3 px-3 border border-border/80 rounded-[var(--radius-sm)] bg-surface/50 text-muted text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {verifiedAdvancePoisha > 0
                        ? bn
                          ? `অর্ডারে ${formatPoishaToBdt(
                              verifiedAdvancePoisha,
                              locale
                            )} অগ্রিম পরিশোধিত আছে${
                              order.manualPaymentTrxId
                                ? ` (TrxID: ${order.manualPaymentTrxId})`
                                : ''
                            }।`
                          : `Order has ${formatPoishaToBdt(
                              verifiedAdvancePoisha,
                              locale
                            )} verified advance${
                              order.manualPaymentTrxId
                                ? ` (TrxID: ${order.manualPaymentTrxId})`
                                : ''
                            }.`
                        : order.paymentTransactions?.length
                          ? bn
                            ? 'লেনদেন জমা হয়েছে, যাচাই সম্পন্ন হলে অগ্রিম হিসাবে গণ্য হবে।'
                            : 'Transaction submitted; it will count as advance after verification.'
                          : bn
                            ? 'এই অর্ডারে এখনো কোনো অগ্রিম পেমেন্ট জমা হয়নি (সম্পূর্ণ COD)।'
                            : 'No advance payment recorded yet (full COD).'}
                    </span>
                    {order.manualPaymentTrxId && verifiedAdvancePoisha === 0 && (
                      <span className="font-mono text-amber-700 dark:text-amber-400">
                        TrxID: {order.manualPaymentTrxId}
                      </span>
                    )}
                    </div>
                    {order.paymentTransactions?.length ? (
                      <div className="divide-y divide-border border border-border rounded-[var(--radius-sm)] bg-surface/40">
                        {order.paymentTransactions.map((transaction, index) => (
                          <div key={`${transaction.trxId}-${index}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-[11px]">
                            <div className="min-w-0 space-y-1">
                              <p className="font-mono font-semibold text-ink">TrxID: {transaction.trxId}</p>
                              <p className="text-muted">{transaction.provider.toUpperCase()} · {bn ? 'জমা:' : 'Submitted:'} {formatDateTime(transaction.submittedAt, locale)}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-ink">{formatPoishaToBdt(transaction.amountPoisha, locale)}</span>
                              <span className="rounded-full border border-border px-2 py-1 text-[10px] text-muted">{SUBMISSION_STATUS_LABELS[transaction.status]?.[bn ? 'bn' : 'en'] ?? transaction.status}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="divide-y divide-border border border-border rounded-[var(--radius-sm)] bg-surface/40">
                    {orderSubmissions.map((sub) => {
                      const statusMeta = SUBMISSION_STATUS_LABELS[sub.status] ?? {
                        bn: sub.status,
                        en: sub.status,
                        toneClass: 'text-muted',
                      };
                      const isPending =
                        sub.status === 'pending_verification' ||
                        sub.status === 'submitted' ||
                        sub.status === 'under_review';
                      const isBusyRow = verifyingTrx === sub.trxId;
                      const isOwnMakerEntry = Boolean(
                        currentUsername &&
                          sub.submittedByUsername &&
                          sub.submittedByUsername === currentUsername
                      );
                      const selfApprovalBlockedForRole =
                        isOwnMakerEntry && !isSuperAdmin;

                      return (
                        <div
                          key={sub.submissionId ?? `${sub.orderNo}-${sub.trxId}`}
                          className="p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-mono font-bold text-sm text-ink tabular-nums">
                                {formatPoishaToBdt(sub.submittedAmountPoisha, locale)}
                              </span>
                              <span className="text-muted" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-semibold text-xs text-ink uppercase">
                                {sub.provider ?? 'bkash Personal'}
                              </span>
                              <span className="text-muted" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono font-semibold text-xs text-ink select-all">
                                {sub.trxId}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyText(`trx-${sub.trxId}`, sub.trxId)}
                                className="min-h-[32px] min-w-[32px] rounded-[var(--radius-sm)] border border-border bg-bg text-muted hover:text-ink hover:border-ink cursor-pointer inline-flex items-center justify-center"
                                title={bn ? 'TrxID কপি করুন' : 'Copy TrxID'}
                                aria-label={bn ? 'TrxID কপি করুন' : 'Copy TrxID'}
                              >
                                {copiedKey === `trx-${sub.trxId}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                            <span
                              className={`text-[11px] font-semibold ${statusMeta.toneClass}`}
                            >
                              {bn ? statusMeta.bn : statusMeta.en}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                            <span>
                              {bn ? 'প্রেরক:' : 'Sender:'}{' '}
                              <span className="font-mono text-ink">
                                {sub.senderPhone || sub.senderPhoneMasked || '—'}
                              </span>
                              {sub.senderPhoneMatchesOrderPhone === false && (
                                <span className="font-semibold text-amber-700 dark:text-amber-400 ml-1">
                                  ({bn ? 'অর্ডার নম্বরের সাথে ভিন্ন' : 'differs from order phone'})
                                </span>
                              )}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {bn ? 'জমা:' : 'Submitted:'}{' '}
                              <span className="font-mono text-ink tabular-nums">
                                {formatDateTime(sub.submittedAt, locale)}
                              </span>
                            </span>
                            {sub.submittedByUsername && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {bn ? 'এন্ট্রি:' : 'Entry by:'}{' '}
                                  <strong className="text-ink">{sub.submittedByUsername}</strong>
                                </span>
                              </>
                            )}
                          </div>

                          {(sub.reviewedByUsername || sub.reviewNoteBn) && (
                            <div className="text-[11px] text-muted pt-1.5 border-t border-border/50 flex flex-wrap items-center gap-x-3 gap-y-1">
                              {sub.reviewedByUsername && (
                                <span className="inline-flex items-center gap-1">
                                  <ShieldCheck
                                    className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {bn ? 'যাচাইকারী:' : 'Reviewed by:'}{' '}
                                    <strong className="text-ink">{sub.reviewedByUsername}</strong>
                                    {sub.reviewedAt
                                      ? ` (${formatDateTime(sub.reviewedAt, locale)})`
                                      : ''}
                                  </span>
                                </span>
                              )}
                              {sub.reviewNoteBn && (
                                <span className="text-ink">
                                  {bn ? 'নোট:' : 'Note:'} {sub.reviewNoteBn}
                                </span>
                              )}
                            </div>
                          )}

                          {isPending && canEditOperations && (
                            <div className="pt-2 border-t border-border/60 flex flex-wrap items-center gap-2">
                              {!isOwnMakerEntry ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusyRow}
                                    onClick={() => void handleQuickVerifyPendingClaim(sub)}
                                    className="min-h-[38px] px-3 py-1 rounded-[var(--radius-sm)] bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    {isBusyRow ? (
                                      <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                    <span>{bn ? 'সরাসরি যাচাই করুন' : 'Verify Now'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusyRow}
                                    onClick={() => {
                                      setAdvTrxId(sub.trxId);
                                      setAdvAmountTaka(
                                        poishaToExactTakaString(sub.submittedAmountPoisha ?? 0)
                                      );
                                      setAdvSenderPhone(sub.senderPhone ?? '');
                                      setShowAddAdvance(true);
                                      paymentCourierSectionRef.current?.scrollIntoView({
                                        behavior: 'smooth',
                                        block: 'start',
                                      });
                                    }}
                                    className="min-h-[38px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-bg text-ink hover:border-ink font-medium text-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    {bn ? 'পরিমাণ সংশোধন' : 'Edit Amount'}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusyRow}
                                  onClick={() => {
                                    setAdvTrxId(sub.trxId);
                                    setAdvAmountTaka(
                                      poishaToExactTakaString(sub.submittedAmountPoisha ?? 0)
                                    );
                                    setAdvSenderPhone(sub.senderPhone ?? '');
                                    setShowAddAdvance(true);
                                    paymentCourierSectionRef.current?.scrollIntoView({
                                      behavior: 'smooth',
                                      block: 'start',
                                    });
                                    window.setTimeout(() => advNoteInputRef.current?.focus(), 120);
                                  }}
                                  className="min-h-[38px] px-3 py-1 rounded-[var(--radius-sm)] bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{bn ? 'কারণসহ যাচাই করুন' : 'Verify with Reason'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusyRow}
                                onClick={() => void handleRejectAdvance(sub)}
                                className="min-h-[38px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-rose-500/40 bg-bg text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 font-semibold text-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                {bn ? 'প্রত্যাখ্যান' : 'Reject'}
                              </button>
                              {selfApprovalBlockedForRole && (
                                <span className="text-[11px] text-amber-800 dark:text-amber-300">
                                  {bn
                                    ? 'নিজের এন্ট্রি — সুপার অ্যাডমিন বা অন্য অপারেটর দিয়ে যাচাই করান।'
                                    : 'Your own entry — have a Super Admin or another operator verify it.'}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Hairline divider merging Payment/Advance & Courier cleanly */}
            <div className="border-t border-border pt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-ink" aria-hidden="true" />
                  <span>
                    {bn
                      ? 'কুরিয়ার, ট্র্যাকিং ও ডেলিভারি জিও'
                      : 'Courier, Tracking & Delivery Geo'}
                  </span>
                  <FunctionInfoBadge
                    locale={locale}
                    titleBn="কুরিয়ার ও ট্র্যাকিং সেটআপ"
                    termEn="Courier & Geo"
                    explanationBn="Steadfast, Pathao, ডাক বিভাগ বা কাস্টম কুরিয়ার বেছে ট্র্যাকিং কোড লিখলে ট্র্যাকিং লিংক অটো তৈরি হয়। পোস্টকোড, ওজন ও Pathao জোন ঠিক থাকলে বাল্ক CSV-তে কোনো এরর দেখাবে না।"
                    explanationEn="Select Steadfast, Pathao, BD Post, or Custom Courier and enter a tracking code to auto-generate the live tracking link. Complete postcode, weight, and Pathao zone ensure clean bulk CSV export."
                  />
                </h4>
                <button
                  type="button"
                  onClick={() => setShowGeoDetails((prev) => !prev)}
                  className="text-[11px] font-medium text-ink underline hover:opacity-80 cursor-pointer"
                >
                  {showGeoDetails
                    ? bn
                      ? 'পোস্টকোড ও Pathao জোন লুকান'
                      : 'Hide PostCode & Pathao Geo'
                    : bn
                    ? 'পোস্টকোড, ওজন ও Pathao জোন এডিট করুন'
                    : 'Edit PostCode, Weight & Pathao Geo'}
                </button>
              </div>

              {order.courierReadiness && !order.courierReadiness.isReady && (
                <div className="p-2.5 border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400 rounded-[var(--radius-sm)] flex items-start gap-2 text-[11px] font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{order.courierReadiness.summaryBn}</span>
                </div>
              )}

              {/* Courier Provider Segmented Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {COURIER_OPTIONS.map((opt) => {
                  const active = courierProvider === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={!canEditOperations}
                      onClick={() => {
                        setCourierProvider(opt.key);
                        setUrlManuallyEdited(false);
                      }}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                        active
                          ? 'bg-ink text-bg border-ink'
                          : 'bg-surface text-ink border-border hover:border-ink'
                      }`}
                    >
                      {bn ? opt.labelBn : opt.labelEn}
                    </button>
                  );
                })}
              </div>

              {/* Custom Courier Name & Presets */}
              {courierProvider === 'manual' && (
                <div className="space-y-2">
                  <label
                    htmlFor="details-custom-courier"
                    className="block text-[11px] font-semibold text-ink"
                  >
                    {bn ? 'কাস্টম কুরিয়ারের নাম *' : 'Custom Courier Name *'}
                  </label>
                  <input
                    id="details-custom-courier"
                    type="text"
                    disabled={!canEditOperations}
                    value={customCourierName}
                    onChange={(e) => setCustomCourierName(e.target.value)}
                    placeholder={
                      bn
                        ? 'যেমন: সুন্দরবন কুরিয়ার, এস.এ পরিবহন, লোকাল রাইডার'
                        : 'e.g. Sundarban Courier, SA Paribahan, Local Rider'
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs focus:outline-none focus:border-ink"
                  />
                  {canEditOperations && (
                    <div className="flex flex-wrap gap-1.5">
                      {CUSTOM_COURIER_PRESETS.map((preset) => {
                        const label = bn ? preset.bn : preset.en;
                        const selected = customCourierName.trim() === label;
                        return (
                          <button
                            key={preset.en}
                            type="button"
                            onClick={() => setCustomCourierName(label)}
                            className={`px-2 py-1 rounded-[var(--radius-sm)] border text-[11px] cursor-pointer transition-colors ${
                              selected
                                ? 'bg-ink text-bg border-ink font-semibold'
                                : 'bg-bg text-muted border-border hover:text-ink hover:border-ink'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Editable Tracking Code & Consignment ID */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="details-tracking-code"
                    className="block text-[11px] font-semibold text-ink"
                  >
                    {bn ? 'ট্র্যাকিং কোড / রসিদ নম্বর' : 'Tracking Code'}
                  </label>
                  <input
                    id="details-tracking-code"
                    type="text"
                    disabled={!canEditOperations}
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value.toUpperCase())}
                    placeholder={
                      courierProvider === 'steadfast'
                        ? 'SF-123456'
                        : courierProvider === 'pathao'
                        ? 'PT-987654'
                        : 'SB-2026-001'
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono font-semibold text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="details-consignment-id"
                    className="block text-[11px] font-semibold text-ink"
                  >
                    {bn ? 'কনসাইনমেন্ট আইডি (Consignment ID)' : 'Consignment ID'}
                  </label>
                  <input
                    id="details-consignment-id"
                    type="text"
                    disabled={!canEditOperations}
                    value={consignmentId}
                    onChange={(e) => setConsignmentId(e.target.value)}
                    placeholder="CNS-ORD-XXXXXX"
                    className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                  />
                </div>
              </div>
              {(() => {
                const dupCourier = findClientDuplicateTracking(allOrders ?? [], {
                  trackingCode,
                  consignmentId,
                  excludeOrderNo: order.orderNo,
                });
                if (!dupCourier) return null;
                return (
                  <p
                    role="alert"
                    className="p-2 border border-rose-500/40 rounded-[var(--radius-sm)] bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px] font-medium"
                  >
                    {dupCourier.field === 'consignmentId'
                      ? bn
                        ? `ডুপ্লিকেট কনসাইনমেন্ট আইডি: "${dupCourier.value}" ইতোমধ্যে অর্ডার ${dupCourier.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
                        : `Duplicate Consignment ID: "${dupCourier.value}" is already used on order ${dupCourier.conflictOrderNo}.`
                      : bn
                      ? `ডুপ্লিকেট ট্র্যাকিং কোড: "${dupCourier.value}" ইতোমধ্যে অর্ডার ${dupCourier.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
                      : `Duplicate Tracking Code: "${dupCourier.value}" is already used on order ${dupCourier.conflictOrderNo}.`}
                  </p>
                );
              })()}

              {/* Editable Tracking Link */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="details-tracking-url"
                    className="text-[11px] font-semibold text-ink inline-flex items-center gap-1"
                  >
                    <Link2 className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                    <span>
                      {bn ? 'কুরিয়ার ট্র্যাকিং লিংক (এডিটযোগ্য)' : 'Courier Tracking URL (Editable)'}
                    </span>
                  </label>
                  {suggestedOfficialUrl &&
                    trackingUrl !== suggestedOfficialUrl &&
                    canEditOperations && (
                      <button
                        type="button"
                        onClick={() => {
                          setTrackingUrl(suggestedOfficialUrl);
                          setUrlManuallyEdited(false);
                        }}
                        className="text-[11px] text-ink underline cursor-pointer"
                      >
                        {bn ? 'অটো লিংক বসান' : 'Use auto link'}
                      </button>
                    )}
                </div>
                <input
                  id="details-tracking-url"
                  type="url"
                  disabled={!canEditOperations}
                  value={trackingUrl}
                  onChange={(e) => {
                    setTrackingUrl(e.target.value);
                    setUrlManuallyEdited(true);
                  }}
                  placeholder={suggestedOfficialUrl ?? 'https://...'}
                  className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  {previewTrackingUrl ? (
                    <a
                      href={previewTrackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-ink hover:underline truncate max-w-[75%]"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate font-mono">{previewTrackingUrl}</span>
                    </a>
                  ) : (
                    <span>
                      {bn
                        ? 'ট্র্যাকিং কোড দিলে অফিসিয়াল লিংক অটো তৈরি হবে বা কাস্টম লিংক পেস্ট করুন।'
                        : 'Enter a tracking code for auto-link or paste a custom URL.'}
                    </span>
                  )}

                  {previewTrackingUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText('courier-url', previewTrackingUrl)
                      }
                      className="inline-flex items-center gap-1 text-ink hover:underline cursor-pointer whitespace-nowrap"
                    >
                      {copiedKey === 'courier-url' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>{bn ? 'কপি হয়েছে' : 'Copied'}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>{bn ? 'লিংক কপি' : 'Copy link'}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {customerTrackingLink && (
                  <div className="pt-1.5 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                    <div className="truncate max-w-[78%]">
                      <span>
                        {bn ? 'গ্রাহক স্ট্যাটাস পেজ: ' : 'Customer tracking page: '}
                      </span>
                      <a
                        href={customerTrackingLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-ink hover:underline"
                      >
                        {customerTrackingLink}
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText('customer-url', customerTrackingLink)
                      }
                      className="inline-flex items-center gap-1 text-ink hover:underline cursor-pointer whitespace-nowrap"
                    >
                      {copiedKey === 'customer-url' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>{bn ? 'কপি হয়েছে' : 'Copied'}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>{bn ? 'কপি' : 'Copy'}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Courier Geo, PostCode, Weight & BD Post Service Type */}
              {showGeoDetails && (
                <div className="pt-3 border-t border-border/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-muted">
                      {bn
                        ? 'কুরিয়ার জিও, পোস্টকোড ও পার্সেল মেটাডেটা'
                        : 'Courier Geo, PostCode & Parcel Metadata'}
                    </span>
                    {canEditOperations && (
                      <button
                        type="button"
                        onClick={() => {
                          const synced = deriveCourierFieldsFromAddress({
                            districtId,
                            upazilaId,
                            area: localityArea,
                            streetAddress,
                            postCode,
                          });
                          setPostCode(synced.postCode);
                          setRecipientCity(synced.recipientCity);
                          setRecipientZone(synced.recipientZone);
                          setRecipientArea(synced.recipientArea);
                        }}
                        className="px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink text-[11px] font-semibold cursor-pointer"
                      >
                        {bn ? 'অটো-সিঙ্ক পোস্টকোড ও জোন' : 'Auto-Sync Geo'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="space-y-1">
                      <label
                        htmlFor="details-post-code"
                        className="block text-[11px] font-medium text-ink"
                      >
                        {bn ? 'পোস্টকোড' : 'Post Code'}
                      </label>
                      <input
                        id="details-post-code"
                        type="text"
                        maxLength={6}
                        disabled={!canEditOperations}
                        value={postCode}
                        onChange={(e) => setPostCode(e.target.value)}
                        placeholder="1209"
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="details-pathao-city"
                        className="block text-[11px] font-medium text-ink"
                      >
                        Pathao City
                      </label>
                      <input
                        id="details-pathao-city"
                        type="text"
                        disabled={!canEditOperations}
                        value={recipientCity}
                        onChange={(e) => setRecipientCity(e.target.value)}
                        placeholder="Dhaka"
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="details-pathao-zone"
                        className="block text-[11px] font-medium text-ink"
                      >
                        Pathao Zone
                      </label>
                      <input
                        id="details-pathao-zone"
                        type="text"
                        disabled={!canEditOperations}
                        value={recipientZone}
                        onChange={(e) => setRecipientZone(e.target.value)}
                        list="details-pathao-zones"
                        placeholder="Dhanmondi"
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs"
                      />
                      <datalist id="details-pathao-zones">
                        {getPathaoZonesForDistrict(districtId).map((z) => (
                          <option key={z} value={z} />
                        ))}
                      </datalist>
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="details-pathao-area"
                        className="block text-[11px] font-medium text-ink"
                      >
                        Pathao Area
                      </label>
                      <input
                        id="details-pathao-area"
                        type="text"
                        disabled={!canEditOperations}
                        value={recipientArea}
                        onChange={(e) => setRecipientArea(e.target.value)}
                        placeholder="Road 27"
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="space-y-1">
                      <label
                        htmlFor="details-pathao-store"
                        className="block text-[11px] font-medium text-ink"
                      >
                        Pathao Store
                      </label>
                      <input
                        id="details-pathao-store"
                        type="text"
                        disabled={!canEditOperations}
                        value={pathaoStoreName}
                        onChange={(e) => setPathaoStoreName(e.target.value)}
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="details-weight-grams"
                        className="block text-[11px] font-medium text-ink"
                      >
                        {bn ? 'ওজন (গ্রাম)' : 'Weight (g)'}
                      </label>
                      <input
                        id="details-weight-grams"
                        type="number"
                        min={50}
                        step={50}
                        disabled={!canEditOperations}
                        value={totalWeightGrams}
                        onChange={(e) =>
                          setTotalWeightGrams(
                            Math.max(50, parseInt(e.target.value, 10) || 500)
                          )
                        }
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="details-bdpost-service"
                        className="block text-[11px] font-medium text-ink"
                      >
                        {bn ? 'BD Post সার্ভিস' : 'BD Post Service'}
                      </label>
                      <select
                        id="details-bdpost-service"
                        disabled={!canEditOperations}
                        value={bdPostServiceType}
                        onChange={(e) =>
                          setBdPostServiceType(
                            normalizeBdPostServiceType(e.target.value)
                          )
                        }
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs"
                      >
                        <option value="VPP_PARCEL">VPP / COD</option>
                        <option value="GEP">GEP</option>
                        <option value="EMS_DAK">EMS</option>
                        <option value="REGISTERED_PARCEL">Registered Parcel</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="details-special-instruction"
                        className="block text-[11px] font-medium text-ink"
                      >
                        {bn ? 'ডেলিভারি নির্দেশনা' : 'Special Instruction'}
                      </label>
                      <input
                        id="details-special-instruction"
                        type="text"
                        disabled={!canEditOperations}
                        value={specialInstruction}
                        onChange={(e) => setSpecialInstruction(e.target.value)}
                        placeholder={bn ? 'ডেলিভারির আগে কল দিন' : 'Call before delivery'}
                        className="w-full min-h-[34px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* =================================================================
              SECTION 2: CUSTOMER & DELIVERY ADDRESS
             ================================================================= */}
          <section ref={customerSectionRef} tabIndex={-1} className="scroll-mt-4 rounded-xl border border-border bg-surface p-4 shadow-sm outline-none sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-ink">
                <MapPin className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {bn ? '২. গ্রাহক ও ডেলিভারি ঠিকানা' : '2. Customer & Delivery Address'}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="গ্রাহক ও ঠিকানা কোয়ালিটি"
                  termEn="Address Quality"
                  explanationBn="বিভাগ, জেলা, উপজেলা, এলাকা, পোস্টকোড ও বাসা/রোড সম্পূর্ণ থাকলে ঠিকানা স্কোর ৭০%+ হয় এবং কুরিয়ারের রিটার্ন বা মিস-রাউটিং কমে।"
                  explanationEn="Complete Division, District, Upazila, area, postcode, and street details push the Address Quality Score above 70% and reduce courier misrouting."
                />
              </h3>
              <span className="font-mono text-[11px] text-muted tabular-nums">
                {bn ? 'ঠিকানা স্কোর:' : 'Address score:'}{' '}
                <strong
                  className={
                    addressQuality.score < 70
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-ink'
                  }
                >
                  {addressQuality.score}%
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="details-customer-name"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn ? 'গ্রাহকের নাম' : 'Customer Name'}
                </label>
                <input
                  id="details-customer-name"
                  type="text"
                  disabled={!canEditOperations}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="details-customer-phone"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn ? 'মোবাইল নম্বর (১১ ডিজিট)' : 'Phone (11 digits)'}
                </label>
                <input
                  id="details-customer-phone"
                  type="text"
                  disabled={!canEditOperations}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-mono text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                />
                {bdCarrier && (
                  <p className="text-[10px] text-muted">
                    {bn ? 'অপারেটর:' : 'Carrier:'} {bdCarrier}
                  </p>
                )}
              </div>
            </div>

            <BangladeshAddressPicker
              variant="admin"
              locale={locale}
              idPrefix="details-order"
              disabled={!canEditOperations}
              divisionId={divisionId}
              districtId={districtId}
              upazilaId={upazilaId}
              area={localityArea}
              postOffice={postOffice}
              postCode={postCode}
              onChange={(patch) => {
                setDivisionId(patch.divisionId);
                setDistrictId(patch.districtId);
                setUpazilaId(patch.upazilaId);
                setLocalityArea(patch.area);
                setPostOffice(patch.postOffice);
                setPostCode(patch.postCode);
                const derived = deriveCourierFieldsFromAddress({
                  districtId: patch.districtId,
                  upazilaId: patch.upazilaId,
                  area: patch.area,
                  streetAddress,
                  postCode: patch.postCode,
                });
                setRecipientCity(derived.recipientCity);
                setRecipientZone(derived.recipientZone);
                setRecipientArea(derived.recipientArea);
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="details-street"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn
                    ? 'স্ট্রিট অ্যাড্রেস (বাসা নং, রোড)'
                    : 'Street Address (House No., Road)'}
                </label>
                <input
                  id="details-street"
                  type="text"
                  disabled={!canEditOperations}
                  value={streetAddress}
                  onChange={(e) => {
                    const nextStreet = e.target.value;
                    setStreetAddress(nextStreet);
                    const composedArea = composeCourierRecipientArea(
                      localityArea,
                      nextStreet
                    );
                    if (composedArea) {
                      setRecipientArea(composedArea);
                    } else {
                      const derived = deriveCourierFieldsFromAddress({
                        districtId,
                        upazilaId,
                        area: localityArea,
                        streetAddress: nextStreet,
                        postCode,
                      });
                      setRecipientArea(derived.recipientArea);
                    }
                  }}
                  placeholder={
                    bn ? 'বাড়ি ২৪, রোড ৭/এ' : 'House 24, Road 7/A'
                  }
                  className="w-full min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-base sm:text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                />
              </div>

              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="details-landmark"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn ? 'ল্যান্ডমার্ক / পরিচিত স্থান (ঐচ্ছিক)' : 'Landmark (Optional)'}
                </label>
                <input
                  id="details-landmark"
                  type="text"
                  disabled={!canEditOperations}
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder={bn ? 'স্কুল, মসজিদ, বাজার বা মোড়' : 'School, mosque, market'}
                  className="w-full min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-base sm:text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                />
              </div>
            </div>
          </section>

          {/* =================================================================
              SECTION 3: ORDER ITEMS (PRODUCTS, QUANTITY & UNIT PRICE)
             ================================================================= */}
          <section ref={itemsSectionRef} tabIndex={-1} className="scroll-mt-4 rounded-xl border border-border bg-surface p-4 shadow-sm outline-none sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-ink">
                <Package className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {bn ? '৩. অর্ডারের পণ্য ও পরিমাণ' : '3. Order Items & Pricing'}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="অর্ডারের পণ্য ও মূল্য পরিবর্তন"
                  termEn="Line Items & Totals"
                  explanationBn="প্যাকিং বা শিপমেন্টের আগে এখানে পণ্যের পরিমাণ (+/−), একক মূল্য পরিবর্তন বা নতুন ভ্যারিয়েন্ট যোগ করা যায়। পরিবর্তনের সাথে সাথেই সাবটোটাল ও COD আপডেট হবে — শেষে 'সংরক্ষণ করুন' চাপুন।"
                  explanationEn="Before packing/shipping, adjust item quantities, unit prices, or add variants here. Subtotal and COD recalculate immediately — click Save at the bottom to persist."
                  formula="Subtotal = Σ (Quantity × Unit Price)"
                />
              </h3>
              <span className="font-mono text-[11px] text-muted tabular-nums">
                {formatLocaleNumber(
                  items.reduce((s, i) => s + i.quantity, 0),
                  locale
                )}{' '}
                {bn ? 'টি আইটেম' : 'units'} ·{' '}
                <strong className="text-ink">
                  {formatPoishaToBdt(liveSubtotalPoisha, locale)}
                </strong>
              </span>
            </div>

            {items.length === 0 ? (
              <p className="text-muted text-xs py-2">
                {bn ? 'কোনো পণ্যের তালিকা পাওয়া যায়নি।' : 'No line items found.'}
              </p>
            ) : (
              <div className="divide-y divide-border border border-border rounded-[var(--radius-sm)]">
                {items.map((item, idx) => {
                  const itemThumb =
                    variantImageMap.get(item.variantId) ?? resolveProductVariantImage(null, null);
                  return (
                  <div
                    key={`${item.variantId}-${idx}`}
                    className="p-3 bg-surface/30 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <img
                          src={itemThumb}
                          alt={localizedField(item, 'productNameBn', locale)}
                          onError={productImageFallback}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="h-11 w-11 shrink-0 rounded-lg border border-border/80 bg-surface object-cover"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-ink leading-snug">
                            {localizedField(item, 'productNameBn', locale)}
                          </p>
                          <p className="text-[11px] text-muted">
                            {localizedField(item, 'variantTitleBn', locale)} ·{' '}
                            <span className="font-mono">{item.publicSku}</span>
                          </p>
                        </div>
                      </div>
                      {canEditCoreOrder && items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          aria-label={bn ? 'পণ্য বাদ দিন' : 'Remove item'}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[var(--radius-sm)] text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 items-end pt-1 tabular-nums">
                      <div>
                        <span className="block text-[10px] text-muted mb-1">
                          {bn ? 'পরিমাণ' : 'Quantity'}
                        </span>
                        <div className="inline-flex items-center border border-border rounded-[var(--radius-sm)] bg-bg">
                          <button
                            type="button"
                            disabled={!canEditCoreOrder || item.quantity <= 1}
                            onClick={() =>
                              handleQuantityChange(idx, item.quantity - 1)
                            }
                            className="px-2 py-1.5 hover:bg-surface disabled:opacity-40 cursor-pointer"
                            aria-label={bn ? 'কমান' : 'Decrease'}
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            aria-label={
                              bn
                                ? `${item.productNameBn} পরিমাণ`
                                : `${item.productNameBn} quantity`
                            }
                            disabled={!canEditCoreOrder}
                            value={item.quantity}
                            onChange={(e) =>
                              handleQuantityChange(
                                idx,
                                parseInt(e.target.value, 10) || 1
                              )
                            }
                            className="w-10 text-center font-mono font-bold text-xs bg-transparent py-1"
                          />
                          <button
                            type="button"
                            disabled={!canEditCoreOrder}
                            onClick={() =>
                              handleQuantityChange(idx, item.quantity + 1)
                            }
                            className="px-2 py-1.5 hover:bg-surface disabled:opacity-40 cursor-pointer"
                            aria-label={bn ? 'বাড়ান' : 'Increase'}
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={`details-item-price-${idx}`}
                          className="block text-[10px] text-muted mb-1"
                        >
                          {bn ? 'একক মূল্য (৳)' : 'Unit Price (৳)'}
                        </label>
                        <input
                          id={`details-item-price-${idx}`}
                          type="text"
                          inputMode="decimal"
                          disabled={!canEditCoreOrder}
                          value={poishaToExactTakaString(item.unitSalePricePoisha)}
                          onChange={(e) => handlePriceChange(idx, e.target.value)}
                          className="w-full min-h-[32px] px-2 py-1 border border-border rounded-[var(--radius-sm)] bg-bg font-mono font-semibold text-xs disabled:opacity-60"
                        />
                      </div>

                      <div className="text-right">
                        <span className="block text-[10px] text-muted mb-1">
                          {bn ? 'সাবটোটাল' : 'Line Total'}
                        </span>
                        <span className="font-mono font-bold text-ink text-xs">
                          {formatPoishaToBdt(item.lineSubtotalPoisha, locale)}
                        </span>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            {canEditCoreOrder && products.length > 0 && (
              <div className="pt-1 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowCatalogPicker((prev) => !prev)}
                  className="inline-flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-emerald-700/25 bg-emerald-50/60 px-3 py-2 text-xs font-semibold text-emerald-950 transition-colors hover:bg-emerald-100/70 dark:border-emerald-400/25 dark:bg-emerald-950/30 dark:text-emerald-100 dark:hover:bg-emerald-950/50 cursor-pointer"
                >
                  {showCatalogPicker ? (
                    <>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      {bn ? 'ক্যাটালগ বন্ধ করুন' : 'Hide product catalog'}
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      {bn
                        ? 'ছবিসহ নতুন পণ্য যোগ করুন'
                        : 'Add products from catalog (with photos)'}
                    </>
                  )}
                </button>
                {showCatalogPicker && (
                  <SmartCatalogProductPicker
                    locale={locale}
                    products={products}
                    categories={categories}
                    selectedQuantities={selectedQuantitiesMap}
                    compact
                    idPrefix="order-details-catalog"
                    onAddVariant={(_productId, variantId) => handleAddVariant(variantId)}
                    onChangeQuantity={(variantId, nextQuantity) => {
                      const idx = items.findIndex((it) => it.variantId === variantId);
                      if (idx >= 0) handleQuantityChange(idx, nextQuantity);
                    }}
                    onRemoveVariant={(variantId) => {
                      const idx = items.findIndex((it) => it.variantId === variantId);
                      if (idx >= 0 && items.length > 1) handleRemoveItem(idx);
                    }}
                  />
                )}
              </div>
            )}
          </section>

          {order.customerNote?.trim() && <section className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-1" aria-label={bn ? 'গ্রাহকের নোট' : 'Customer note'}>
            <h3 className="font-semibold text-ink text-sm">{bn ? 'গ্রাহকের নোট' : 'Customer note'}</h3>
            <p className="whitespace-pre-wrap break-words text-ink">{order.customerNote}</p>
          </section>}

          {/* =================================================================
              SECTION 4: CALL CONFIRMATION, ORDER STATUS & STAFF NOTES
             ================================================================= */}
          <section ref={statusSectionRef} tabIndex={-1} className="scroll-mt-4 rounded-xl border border-border bg-surface p-4 shadow-sm outline-none sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-ink">
                <PhoneCall className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {bn
                    ? '৪. কল কনফার্মেশন, স্ট্যাটাস ও নোট'
                    : '4. Call Outcome, Order Status & Notes'}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="কল কনফার্মেশন ও অর্ডার স্ট্যাটাস"
                  termEn="Call & Status Flow"
                  explanationBn="গ্রাহককে কল করার ফলাফল (কনফার্ম/রিসিভ করেনি/কলব্যাক/বাতিল) রেকর্ড করুন এবং ধাপে ধাপে অর্ডারের অবস্থা পরিবর্তন করুন। প্রতি স্ট্যাটাস পরিবর্তনে স্টক ও এসক্রো হিসাব স্বয়ংক্রিয়ভাবে সামঞ্জস্য হয়।"
                  explanationEn="Log confirmation call outcomes and advance order statuses along valid lifecycle transitions. Stock reservation and vendor escrow automatically reconcile on status changes."
                />
              </h3>
              {!isVendor && normalizeBdPhone(order.customerPhone ?? '') && <a href={`tel:${normalizeBdPhone(order.customerPhone ?? '')}`} onClick={() => { if (order.orderNo) onLogCall(order.orderNo); }} className="inline-flex min-h-[40px] items-center gap-2 rounded-[var(--radius-sm)] bg-ink px-3 font-semibold text-bg"><PhoneCall className="w-4 h-4" aria-hidden="true" />{bn ? 'গ্রাহককে কল করুন' : 'Call customer'}</a>}
              <span className="font-mono text-[11px] text-muted tabular-nums">
                {bn ? 'মোট কল চেষ্টা:' : 'Call attempts:'}{' '}
                {formatLocaleNumber(order.callAttempts ?? 0, locale)}
              </span>
            </div>

            {canEditOperations && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-semibold text-ink">
                  {bn ? 'কল ফলাফল (Call Outcome)' : 'Call Outcome'}
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCallStatus('confirmed_yes');
                      if (order.status === 'pending_confirmation') {
                        setOrderStatus('confirmed');
                      }
                    }}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      callStatus === 'confirmed_yes'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-surface text-ink border-border hover:border-ink'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{bn ? 'হ্যাঁ (নিশ্চিত)' : 'Confirmed'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCallStatus('not_answered_busy')}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      callStatus === 'not_answered_busy'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-surface text-ink border-border hover:border-ink'
                    }`}
                  >
                    <PhoneMissed className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{bn ? 'ব্যস্ত / ধরেননি' : 'No Answer'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      !['pending_confirmation', 'confirmed', 'packed'].includes(
                        order.status ?? ''
                      )
                    }
                    onClick={() => {
                      setCallStatus('cancelled_no');
                      setOrderStatus('cancelled');
                    }}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 ${
                      callStatus === 'cancelled_no'
                        ? 'bg-rose-700 text-white border-rose-700'
                        : 'bg-surface text-ink border-border hover:border-ink'
                    }`}
                  >
                    <XSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{bn ? 'না (বাতিল)' : 'Cancel Order'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCallStatus('call_back_requested')}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      callStatus === 'call_back_requested'
                        ? 'bg-ink text-bg border-ink'
                        : 'bg-surface text-ink border-border hover:border-ink'
                    }`}
                  >
                    <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{bn ? 'পরে কল' : 'Call Back'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="details-order-status"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn ? 'অর্ডার স্ট্যাটাস (এডিটযোগ্য)' : 'Order Status (Editable)'}
                </label>
                <select
                  id="details-order-status"
                  disabled={!canEditOperations || allowedNextStatuses.length === 0}
                  value={orderStatus}
                  onChange={(e) => setOrderStatus(e.target.value as OrderStatus)}
                  className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink font-semibold text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                >
                  {order.status && (
                    <option value={order.status}>
                      {bn
                        ? `${ORDER_STATUS_META[order.status]?.bn ?? order.status} (বর্তমান)`
                        : `${ORDER_STATUS_META[order.status]?.en ?? order.status} (Current)`}
                    </option>
                  )}
                  {allowedNextStatuses.map((st) => (
                    <option key={st} value={st}>
                      → {bn ? ORDER_STATUS_META[st]?.bn ?? st : ORDER_STATUS_META[st]?.en ?? st}
                    </option>
                  ))}
                </select>
                {order.status === 'packed' && orderStatus === 'shipped' && !trackingCode.trim() && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                    {bn
                      ? 'শিপড করার জন্য উপরে ট্র্যাকিং কোড যুক্ত করুন।'
                      : 'Enter a tracking code above to mark as Shipped.'}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="details-order-source"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn ? 'অর্ডার সোর্স' : 'Order Source'}
                </label>
                <select
                  id="details-order-source"
                  disabled={!canEditCoreOrder}
                  value={orderSource}
                  onChange={(e) => setOrderSource(e.target.value as OrderSource)}
                  className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                >
                  <option value="storefront">
                    {bn ? 'ওয়েবসাইট (Storefront)' : 'Storefront'}
                  </option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="phone_call">
                    {bn ? 'ফোন কল (Phone Call)' : 'Phone Call'}
                  </option>
                  <option value="facebook">Facebook</option>
                  <option value="instagram">Instagram</option>
                  <option value="other">{bn ? 'অন্যান্য' : 'Other'}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="details-staff-note"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn ? 'অভ্যন্তরীণ স্টাফ নোট' : 'Internal Staff Note'}
                </label>
                <input
                  id="details-staff-note"
                  type="text"
                  disabled={!canEditOperations}
                  value={staffNote}
                  onChange={(e) => setStaffNote(e.target.value)}
                  placeholder={
                    bn
                      ? 'যেমন: গ্রাহক বিকেলে ডেলিভারি চেয়েছেন'
                      : 'e.g. Customer requested afternoon delivery'
                  }
                  className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="details-call-note"
                  className="block text-[11px] font-semibold text-ink"
                >
                  {bn ? 'কল নোট / ওভাররাইড মন্তব্য' : 'Call / Override Note'}
                </label>
                <input
                  id="details-call-note"
                  type="text"
                  disabled={!canEditOperations}
                  value={callStatusNote}
                  onChange={(e) => {
                    setCallStatusNote(e.target.value);
                    setOverrideReason(e.target.value);
                  }}
                  placeholder={
                    bn
                      ? 'যেমন: ফোনে কথা বলে ঠিকানা নিশ্চিত করা হয়েছে'
                      : 'e.g. Address verified over phone call'
                  }
                  className="w-full min-h-[36px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink text-xs disabled:opacity-60 focus:outline-none focus:border-ink"
                />
              </div>
            </div>
          </section>
        </div>
      )}
    </ResponsiveSheet>
  );
}
