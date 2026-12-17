'use client';
import { fetchWithTimeout, isTimeoutError } from '@/lib/http/fetch-with-timeout';
import { localizedFetch as fetch } from '@/lib/i18n/localized-fetch';
import { uiText } from '@/lib/i18n/ui-text';
import { poishaToExactTakaString, tryParseNonNegativeTakaToPoisha } from '@/lib/admin/money-input';



// src/components/storefront/checkout-client.tsx
// Single-Page Accordion Checkout (01_FRONTEND_MASTER_PROMPT):
//   - Cascading 64-District -> Upazila Dropdown (official nuhil/bangladesh-geocode)
//   - Real-Time Address Quality Score & Landmark Prompt
//   - Weight & District-Based Delivery Method Selector (Courier vs Bangladesh Post Office vs Free Delivery)
//   - Server-Validated Promo Code Input (POST /api/promo/validate)
//   - COD & Manual bKash Send Money (TrxID) Payment Selector
//   - Idempotent Order Submission (POST /api/orders)

import * as React from 'react';
import { Link } from 'wouter';
import { useLocation } from 'wouter';
import {
  ShieldCheck,
  Truck,
  Tag,
  CreditCard,
  MapPin,
  AlertCircle,
  CheckCircle2,
  ShoppingBag,
  ArrowLeft,
  Plus,
  Minus,
  Trash2,
  Copy,
  Check,
} from 'lucide-react';
import type {
  CategoryRecord,
  PublicSafeSiteSettingsDTO,
} from '@/lib/db/repository';
import {
  getDistrictById,
  getThanasByDistrict,
} from '@/lib/geo/bd-geocode';
import {
  deriveCourierFieldsFromAddress,
  extractLocalityArea,
} from '@/lib/geo/bd-courier-geo';
import {
  getDivisionForDistrict,
  resolveDirectoryDefaultsForGeo,
} from '@/lib/geo/bd-address-directory';
import { formatPoishaToBdt as formatMoney } from '@/lib/money';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import {
  evaluateAddressQuality,
  normalizeBdPhone,
  checkoutDataSchema,
  type CheckoutData,
} from '@/lib/validators';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { useLocaleStore } from '@/store/use-locale-store';
import { useCartStore } from '@/store/use-cart-store';
import { useCustomerAuthModal } from '@/store/use-customer-auth-modal';
import { Badge, Button, Card, EmptyState, Input } from '../ui/primitives';
import { BangladeshAddressPicker } from '../geo/bangladesh-address-picker';
import { StorefrontShell } from './storefront-shell';
import type { SavedCustomerAddress } from './account-client';
import { trackEvent, trackPurchase } from '@/lib/analytics/tracker';

export interface CheckoutClientProps {
  siteSettings: PublicSafeSiteSettingsDTO;
  categories: CategoryRecord[];
}

export function CheckoutClient({
  siteSettings,
  categories,
}: CheckoutClientProps) {
  const [, navigate] = useLocation();
  const locale = useLocaleStore((s) => s.locale);
  const dict = useLocaleStore((s) => s.t());

  const cartItems = useCartStore((s) => s.items);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const clearCart = useCartStore((s) => s.clearCart);

  // Customer & Address Form State
  const [customerName, setCustomerName] = React.useState('');
  const [customerPhone, setCustomerPhone] = React.useState('');
  const [customerEmail, setCustomerEmail] = React.useState('');
  const [savedAddresses, setSavedAddresses] = React.useState<SavedCustomerAddress[]>([]);
  const mainAccountIdentityRef = React.useRef<{ name: string; phone: string }>({ name: '', phone: '' });
  const openAuthModal = useCustomerAuthModal((s) => s.openAuthModal);
  const sessionVersion = useCustomerAuthModal((s) => s.sessionVersion);
  const [districtConfirmed, setDistrictConfirmed] = React.useState(false);
  const [thanaConfirmed, setThanaConfirmed] = React.useState(false);
  const [divisionId, setDivisionId] = React.useState<number>(6); // Default Dhaka Division (6)
  const [districtId, setDistrictId] = React.useState<number>(47); // Default Dhaka (47)
  const [upazilaId, setUpazilaId] = React.useState<number>(
    () => getThanasByDistrict(47)[0]?.id ?? 365
  );
  const [postCode, setPostCode] = React.useState<string>('1209');
  const [postOffice, setPostOffice] = React.useState<string>('Jigatola TSO');
  const [localityArea, setLocalityArea] = React.useState<string>('');
  const [streetAddress, setStreetAddress] = React.useState('');
  const [landmark, setLandmark] = React.useState('');
  const [customerNote, setCustomerNote] = React.useState('');

  const derivedCourier = React.useMemo(
    () =>
      deriveCourierFieldsFromAddress({
        districtId,
        upazilaId,
        area: localityArea,
        streetAddress,
        postCode,
      }),
    [districtId, upazilaId, localityArea, streetAddress, postCode]
  );

  const [deliveryMethod, setDeliveryMethod] = React.useState<
    'courier' | 'post_office'
  >('courier');
  const [paymentMethod, setPaymentMethod] = React.useState('');
  const [manualPaymentTrxId, setManualPaymentTrxId] = React.useState('');
  const [manualAmountTaka, setManualAmountTaka] = React.useState('');
  const manualAmountTouched = React.useRef(false);
  const [copiedMfsNumber, setCopiedMfsNumber] = React.useState(false);

  // Promo Code State
  const [promoInput, setPromoInput] = React.useState('');
  const [appliedPromoCode, setAppliedPromoCode] = React.useState<string | null>(
    null
  );
  const [promoMessage, setPromoMessage] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isCheckingPromo, setIsCheckingPromo] = React.useState(false);

  // Submission & Idempotency State
  const [idempotencyKey, setIdempotencyKey] = React.useState(
    () => crypto.randomUUID()
  );
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const [sessionStatus, setSessionStatus] = React.useState<'loading' | 'authenticated' | 'anonymous' | 'error'>('loading');
  const checkoutTrackedRef = React.useRef(false);
  const hasCartItems = cartItems.length > 0;

  React.useEffect(() => {
    if (hasCartItems && !checkoutTrackedRef.current) {
      checkoutTrackedRef.current = true;
      trackEvent('checkout_step', { path: '/checkout' });
    }
  }, [hasCartItems]);

  React.useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    // A blocked or very slow session probe must never leave checkout permanently disabled.
    const sessionTimer = window.setTimeout(
      () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
      15_000,
    );
    fetch('/api/account/orders', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Account unavailable');
        const data = await response.json() as {
          authenticated?: boolean;
          fullName?: string;
          customerPhone?: string;
          customerEmail?: string | null;
          savedAddresses?: Array<{
            id: string;
            addressType?: 'home' | 'office' | 'business' | 'other';
            label: string;
            recipientName?: string;
            deliveryPhone?: string;
            divisionId?: number;
            districtId: number;
            upazilaId: number;
            postCode?: string;
            postOffice?: string;
            recipientCity?: string;
            recipientZone?: string;
            recipientArea?: string;
            streetAddress: string;
            landmark?: string;
            isDefault?: boolean;
          }>;
          deliveryProfile?: {
            customerName: string;
            customerPhone: string;
            customerEmail: string | null;
            divisionId?: number;
            districtId: number;
            upazilaId: number;
            postCode?: string;
            postOffice?: string;
            recipientCity?: string;
            recipientZone?: string;
            recipientArea?: string;
            streetAddress: string;
            landmark: string;
          } | null;
        };
        if (controller.signal.aborted) return;
        setSessionStatus(data.authenticated ? 'authenticated' : 'anonymous');
        if (data.authenticated) {
          const profile = data.deliveryProfile;
          const accountAddresses: SavedCustomerAddress[] = Array.isArray(data.savedAddresses)
            ? data.savedAddresses
                .filter(
                  (a) =>
                    Boolean(
                      a &&
                        typeof a.id === 'string' &&
                        typeof a.label === 'string' &&
                        typeof a.streetAddress === 'string' &&
                        getDistrictById(a.districtId) &&
                        getThanasByDistrict(a.districtId).some((t) => t.id === a.upazilaId),
                    ),
                )
                .map((a) => ({
                  id: a.id,
                  label: a.label,
                  addressType: a.addressType,
                  recipientName: a.recipientName,
                  deliveryPhone: a.deliveryPhone,
                  isDefault: a.isDefault,
                  divisionId: a.divisionId,
                  districtId: a.districtId,
                  upazilaId: a.upazilaId,
                  postCode: a.postCode,
                  postOffice: a.postOffice,
                  recipientCity: a.recipientCity,
                  recipientZone: a.recipientZone,
                  recipientArea: a.recipientArea,
                  streetAddress: a.streetAddress,
                  landmark: a.landmark ?? '',
                }))
            : [];
          if (accountAddresses.length > 0) {
            setSavedAddresses(accountAddresses);
          }
          const defaultAddr = accountAddresses.find((a) => a.isDefault) ?? accountAddresses[0];
          const primaryName = data.fullName || profile?.customerName || '';
          const primaryPhone = data.customerPhone || profile?.customerPhone || '';
          mainAccountIdentityRef.current = { name: primaryName, phone: primaryPhone };
          setCustomerPhone(
            (current) =>
              current ||
              defaultAddr?.deliveryPhone ||
              primaryPhone,
          );
          setCustomerName(
            (current) =>
              current ||
              defaultAddr?.recipientName ||
              primaryName,
          );
          setCustomerEmail((current) => current || profile?.customerEmail || data.customerEmail || '');
          const seedGeo = defaultAddr ?? profile;
          if (seedGeo) {
            setStreetAddress((current) => current || seedGeo.streetAddress);
            setLandmark((current) => current || seedGeo.landmark || '');
            if (getDistrictById(seedGeo.districtId) && getThanasByDistrict(seedGeo.districtId).some(t => t.id === seedGeo.upazilaId)) {
              setDistrictId(seedGeo.districtId); setUpazilaId(seedGeo.upazilaId);
              setDistrictConfirmed(true); setThanaConfirmed(true);
              const extractedArea = extractLocalityArea(
                seedGeo.recipientArea,
                seedGeo.streetAddress
              );
              const dirDefaults = resolveDirectoryDefaultsForGeo({
                districtId: seedGeo.districtId,
                upazilaId: seedGeo.upazilaId,
                existingPostCode: seedGeo.postCode,
                existingArea: extractedArea,
                existingPostOffice: seedGeo.postOffice,
              });
              setDivisionId(seedGeo.divisionId ?? getDivisionForDistrict(seedGeo.districtId)?.id ?? dirDefaults.divisionId);
              setPostCode(seedGeo.postCode || dirDefaults.postCode);
              setPostOffice(seedGeo.postOffice || dirDefaults.postOffice);
              setLocalityArea(extractedArea || dirDefaults.area);
            }
          }
        } else {
          mainAccountIdentityRef.current = { name: '', phone: '' };
        }
      })
      .catch((error) => {
        if (disposed) return;
        setSessionStatus(isTimeoutError(error) ? 'anonymous' : 'error');
      })
      .finally(() => window.clearTimeout(sessionTimer));
    return () => { disposed = true; window.clearTimeout(sessionTimer); controller.abort(); };
  }, [sessionVersion]);

  React.useEffect(() => {
    if (sessionStatus === 'authenticated') return;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('bg_saved_addresses') ?? '[]');
      if (Array.isArray(saved)) setSavedAddresses((prev) => prev.length > 0 ? prev : saved.filter((a): a is SavedCustomerAddress =>
        Boolean(a && typeof a.id === 'string' && typeof a.label === 'string' && typeof a.streetAddress === 'string' && typeof a.landmark === 'string' && getDistrictById(a.districtId) && getThanasByDistrict(a.districtId).some(t => t.id === a.upazilaId))));
    } catch { /* A missing or invalid local address never blocks checkout. */ }
  }, [sessionStatus]);

  // Only identifiers and quantities go to the server; stored cart prices are not trusted.
  const quoteItems = React.useMemo(() => cartItems.map(({ productId, variantId, quantity }) =>
    ({ productId, variantId, quantity })), [cartItems]);
  const quoteQuery = JSON.stringify({
    districtId,
    items: quoteItems,
    ...(appliedPromoCode ? { promoCode: appliedPromoCode } : {}),
  });
  const [checkoutResult, setCheckoutResult] = React.useState<{ key: string; data: CheckoutData } | null>(null);
  const [quoteError, setQuoteError] = React.useState<string | null>(null);
  const [quoteRetry, setQuoteRetry] = React.useState(0);
  React.useEffect(() => {
    if (!hasCartItems) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setQuoteError(locale === 'bn' ? 'হিসাব পেতে দেরি হচ্ছে। আবার চেষ্টা করুন।' : 'Quote timed out. Please retry.');
    }, 15_000);
    setQuoteError(null);
    fetch(`/api/page-data?${new URLSearchParams({ pagePath: '/checkout', q: quoteQuery })}`, {
      cache: 'no-store', signal: controller.signal,
    }).then(async response => {
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error(body.errorBn || 'হিসাব পাওয়া যায়নি।');
      const data = checkoutDataSchema.parse(body.data?.props?.checkout);
      if (!data.quote || !data.paymentMethods.length ||
          data.quote.lines.length !== quoteItems.length ||
          data.quote.lines.some((line, index) => {
            const item = quoteItems[index];
            return line.productId !== item.productId || line.variantId !== item.variantId || line.quantity !== item.quantity;
          }) ||
        !data.quote.deliveryQuotes.some(q => q.method === 'courier') ||
        !data.quote.deliveryQuotes.some(q => q.method === 'post_office')) throw new Error('অসম্পূর্ণ চেকআউট তথ্য।');
      if (!controller.signal.aborted) setCheckoutResult({ key: quoteQuery, data });
    }).catch(() => {
      if (!controller.signal.aborted) setQuoteError(locale === 'bn'
        ? 'ডেলিভারি ও পেমেন্টের তথ্য পাওয়া যায়নি। আবার চেষ্টা করুন।'
        : 'Delivery and payment information could not be loaded. Please retry.');
    }).finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [quoteQuery, quoteItems, hasCartItems, quoteRetry, locale]);

  const checkoutData = checkoutResult?.data;
  const quote = checkoutData?.quote;
  const quoteReady = districtConfirmed && checkoutResult?.key === quoteQuery && !quoteError;
  const paymentMethods = checkoutData?.paymentMethods ?? [];
  const hasItemRequiringAdvance = quote?.hasItemRequiringAdvance ?? false;
  const selectedPayment = paymentMethods.find(method => method.code === paymentMethod &&
    (!hasItemRequiringAdvance || method.kind !== 'cash')) ??
    paymentMethods.find(method => !hasItemRequiringAdvance || method.kind !== 'cash');
  const effectivePaymentMethod = selectedPayment?.code ?? '';
  const isManualPayment = selectedPayment?.kind === 'manual';
  const subtotalPoisha = quote?.subtotalPoisha ?? 0;
  const promoDiscountPoisha = quote?.discountPoisha ?? 0;
  const selectedDistrict =
    getDistrictById(districtId) ?? getDistrictById(47)!;
  const courierChargeCalc = quote?.deliveryQuotes.find(q => q.method === 'courier');
  const bdPostChargeCalc = quote?.deliveryQuotes.find(q => q.method === 'post_office');
  const activeDeliveryCalc =
    deliveryMethod === 'post_office' ? bdPostChargeCalc : courierChargeCalc;
  const totalPayablePoisha = activeDeliveryCalc?.totalPayablePoisha ?? 0;
  const requiredAdvancePoisha = activeDeliveryCalc?.requiredAdvancePoisha ?? 0;
  const courierChargePoisha = activeDeliveryCalc?.finalChargePoisha ?? 0;
  // What the customer is expected to send via bKash: the required advance if
  // the cart demands one, else the delivery charge, else the full amount.
  const suggestedManualPoisha =
    requiredAdvancePoisha > 0
      ? requiredAdvancePoisha
      : courierChargePoisha > 0
      ? courierChargePoisha
      : totalPayablePoisha;
  const manualAmountPoisha = (() => {
    const parsed = tryParseNonNegativeTakaToPoisha(manualAmountTaka);
    return parsed !== null && parsed > 0 ? parsed : 0;
  })();
  const displayedAdvancePoisha = isManualPayment
    ? Math.min(totalPayablePoisha, manualAmountPoisha > 0 ? manualAmountPoisha : suggestedManualPoisha)
    : requiredAdvancePoisha > 0
    ? Math.min(totalPayablePoisha, requiredAdvancePoisha)
    : activeDeliveryCalc?.finalChargePoisha ?? 0;
  const formatPoishaToBdt = (amount: number, language: typeof locale) =>
    quoteReady ? formatMoney(amount, language) : '…';

  React.useEffect(() => {
    if (!isManualPayment || manualAmountTouched.current) return;
    if (suggestedManualPoisha <= 0) return;
    setManualAmountTaka(poishaToExactTakaString(suggestedManualPoisha));
  }, [isManualPayment, suggestedManualPoisha]);

  React.useEffect(() => {
    manualAmountTouched.current = false;
    setManualAmountTaka('');
  }, [effectivePaymentMethod]);

  // Live Address Quality Evaluation
  const addressQuality = React.useMemo(
    () =>
      evaluateAddressQuality({
        districtId,
        upazilaId,
        streetAddress,
        landmark,
        customerPhone: customerPhone || '01700000000',
      }),
    [districtId, upazilaId, streetAddress, landmark, customerPhone]
  );

  const handleApplyPromo = async () => {
    const code = promoInput.trim();
    if (!code || cartItems.length === 0) return;

    setIsCheckingPromo(true);
    setPromoMessage(null);
    try {
      const res = await fetch('/api/promo/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          items: cartItems.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
          })),
        }),
      });
      const data = (await res.json()) as {
        valid: boolean;
        code: string;
        discountPoisha: number;
        reasonBn: string;
      };

      if (data.valid) {
        setAppliedPromoCode(data.code);
        setPromoMessage({ type: 'success', text: data.reasonBn });
      } else {
        setAppliedPromoCode(null);
        setPromoMessage({ type: 'error', text: data.reasonBn });
      }
    } catch {
      setPromoMessage({
        type: 'error',
        text: 'প্রোমো কোড যাচাই করতে সমস্যা হয়েছে।',
      });
    } finally {
      setIsCheckingPromo(false);
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromoCode(null);
    setPromoInput('');
    setPromoMessage(null);
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setSubmitError(null);

    if (!quoteReady || !activeDeliveryCalc || !selectedPayment || isCheckingPromo) {
      setSubmitError(locale === 'bn' ? 'সার্ভারের হিসাব আসা পর্যন্ত অপেক্ষা করুন।' : 'Please wait for the server quote.');
      return;
    }
    if (sessionStatus === 'loading' || sessionStatus === 'error') {
      setSubmitError(locale === 'bn' ? 'চেকআউট প্রস্তুত হচ্ছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।' : 'Checkout is being prepared. Please try again shortly.');
      return;
    }

    const normalizedPhone = normalizeBdPhone(customerPhone);
    if (!customerName.trim() || customerName.trim().length < 2) {
      setSubmitError('অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন।');
      return;
    }
    if (!normalizedPhone) {
      setSubmitError(
        'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।'
      );
      return;
    }
    if (!districtConfirmed || !thanaConfirmed) {
      setSubmitError(locale === 'bn' ? 'জেলা ও উপজেলা / থানা নির্বাচন করুন।' : 'Please select your district and upazila or thana.');
      return;
    }
    if (streetAddress.trim().length < 6) {
      setSubmitError('বাড়ি, রোড ও এলাকার বিস্তারিত ঠিকানা লিখুন।');
      return;
    }
    // Checkout is the only place a precise district is legitimately known: the visitor typed
    // it. It is sent WITHOUT any address text, so the analytics store never sees a street.
    trackEvent('geo_resolved', { district_id: districtId, upazila_id: upazilaId });
    if (hasItemRequiringAdvance && !isManualPayment) {
      setSubmitError(
        'এই অর্ডারে কুরিয়ার ডেলিভারি চার্জ অগ্রিম প্রযোজ্য। অনুগ্রহ করে বিকাশ নির্বাচন করুন।'
      );
      return;
    }
    if (isManualPayment && manualPaymentTrxId.trim().length < 5) {
      setSubmitError(
        'বিকাশ সেন্ড মানির সঠিক Transaction ID (TrxID) লিখুন।'
      );
      return;
    }
    if (isManualPayment && manualAmountPoisha <= 0) {
      setSubmitError('বিকাশে কত টাকা পাঠিয়েছেন সেটি লিখুন।');
      return;
    }
    if (isManualPayment && manualAmountPoisha > totalPayablePoisha) {
      setSubmitError(
        'পাঠানো টাকা মোট প্রদেয় টাকার চেয়ে বেশি হতে পারে না।'
      );
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const advancePortion = isManualPayment ? manualAmountPoisha : 0;

      const response = await fetchWithTimeout('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey,
          expectedTotalPoisha: totalPayablePoisha,
          customerName: customerName.trim(),
          customerPhone: normalizedPhone,
          customerEmail: customerEmail.trim() || undefined,
          divisionId,
          districtId,
          upazilaId,
          postCode: postCode.trim() || derivedCourier.postCode || undefined,
          postOffice: postOffice.trim() || undefined,
          recipientCity: derivedCourier.recipientCity || undefined,
          recipientZone: derivedCourier.recipientZone || undefined,
          recipientArea: derivedCourier.recipientArea || undefined,
          streetAddress: streetAddress.trim(),
          landmark: landmark.trim(),
          source: 'storefront',
          deliveryMethod,
          paymentMethod: effectivePaymentMethod,
          manualPaymentTrxId:
            isManualPayment
              ? manualPaymentTrxId.trim().toUpperCase()
              : undefined,
          advancePaidPoisha: advancePortion,
          promoCode: appliedPromoCode ?? undefined,
          customerNote: customerNote.trim(),
          specialInstruction: customerNote.trim() || undefined,
          items: cartItems.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
          })),
        }),
      });

      const result = (await response.json()) as {
        success: boolean;
        code?: string;
        errorBn?: string;
        order?: { orderNo: string; secureTrackingToken?: string };
      };

      if (!response.ok || !result.success || !result.order?.orderNo) {
        if (response.status === 409 && result.code === 'QUOTE_CHANGED') {
          setCheckoutResult(null);
          setQuoteRetry(value => value + 1);
          setSubmitError(locale === 'bn' ? 'মোট মূল্য পরিবর্তিত হয়েছে। নতুন হিসাব দেখে আবার নিশ্চিত করুন।'
            : 'Your total changed. Review the new quote and confirm again.');
          return;
        }
        if (response.status === 401) setSessionStatus('anonymous');
        // A definitive validation/stock rejection created nothing, so the next
        // attempt must not inherit this request's key: reusing it with edited
        // fields is refused as "same key, different order" and looks like the
        // checkout simply refusing to place the order.
        if ([400, 403, 413, 422].includes(response.status)) {
          setIdempotencyKey(crypto.randomUUID());
        }
        setSubmitError(
          result.errorBn ?? 'অর্ডার সম্পন্ন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
        );
        setIsSubmitting(false);
        return;
      }

      const trackingRef =
        result.order.secureTrackingToken || result.order.orderNo;

      // Save secureTrackingToken to recent orders in localStorage for easy Customer Account lookup
      try {
        const rawRecent = window.localStorage.getItem('bg_recent_orders');
        const list: string[] = rawRecent ? JSON.parse(rawRecent) : [];
        if (!list.includes(trackingRef)) {
          list.unshift(trackingRef);
          window.localStorage.setItem(
            'bg_recent_orders',
            JSON.stringify(list.slice(0, 10))
          );
        }
      } catch {
        // Ignore storage error
      }

      trackPurchase({
        orderNo: result.order.orderNo,
        valuePoisha: totalPayablePoisha,
      });
      // A one-time, session-scoped install suggestion on the confirmed order page.
      try {
        window.sessionStorage.setItem('pb_install_after_order', JSON.stringify({ trackingRef, orderNo: result.order.orderNo }));
      } catch { /* Private browsing may block storage; checkout must still succeed. */ }
      clearCart();
      const guestReminder = sessionStatus === 'anonymous' && Boolean(result.order.secureTrackingToken) ? '?guest=1' : '';
      navigate(`/order-tracking/${encodeURIComponent(trackingRef)}${guestReminder}`);
    } catch (error) {
      setSubmitError(isTimeoutError(error)
        ? 'সার্ভার সময়মতো সাড়া দেয়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
        : 'নেটওয়ার্ক ত্রুটি। অনুগ্রহ করে আবার চেষ্টা করুন।');
      setIsSubmitting(false);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <StorefrontShell siteSettings={siteSettings} categories={categories}>
      <div className="checkout-page max-w-7xl mx-auto px-3.5 sm:px-4 py-4 sm:py-10 space-y-4 sm:space-y-7">
        {sessionStatus === 'error' && (
          <Card className="space-y-3">
            <p role="status" className="text-sm">{locale === 'bn' ? 'চেকআউট প্রস্তুত করা যায়নি। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।' : 'Checkout could not be prepared. Please refresh and try again.'}</p>
          </Card>
        )}
        <div className="checkout-heading flex flex-wrap items-end justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <Link href="/shop" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[#53685d] hover:text-[var(--store-accent)]">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /><span>{dict.common.continueShopping}</span>
            </Link>
            <p className="checkout-eyebrow">{locale === 'bn' ? 'আপনার অর্ডার' : 'YOUR ORDER'}</p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#162b20]">{locale === 'bn' ? 'অর্ডার সম্পন্ন করুন' : 'Complete your order'}</h1>
            <p className="mt-1.5 sm:mt-2 max-w-xl text-sm leading-relaxed text-[#607268]">{locale === 'bn' ? 'ঠিকানা, ডেলিভারি ও পেমেন্টের তথ্য দিয়ে অর্ডার নিশ্চিত করুন।' : 'Add your delivery details and choose how you would like to pay.'}</p>
          </div>
          <div className="checkout-header-note shrink-0"><ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />{locale === 'bn' ? 'নিরাপদ চেকআউট' : 'Secure checkout'}</div>
        </div>

        {hasCartItems && (!quoteReady || quoteError) && (
          <Card className="space-y-3">
            <p role={quoteError ? 'alert' : 'status'} className="text-sm">
              {quoteError ?? (!districtConfirmed ? (locale === 'bn' ? 'ডেলিভারি চার্জ দেখতে নিচে জেলা নির্বাচন করুন।' : 'Select a district below to calculate delivery charges.') : (locale === 'bn' ? 'ডেলিভারি ও পেমেন্টের হিসাব আসছে…' : 'Loading delivery and payment information…'))}
            </p>
            {quoteError && <Button type="button" variant="outline" onClick={() => {
              setCheckoutResult(null);
              setQuoteError(null);
              setQuoteRetry(value => value + 1);
            }}>{locale === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}</Button>}
          </Card>
        )}
        {cartItems.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="w-6 h-6" aria-hidden="true" />}
            title={dict.cart.emptyTitle}
            description={dict.cart.emptySubtitle}
            actionLabel={dict.common.continueShopping}
            onAction={() => navigate('/')}
          />
        ) : !activeDeliveryCalc || !courierChargeCalc || !bdPostChargeCalc ? null : (
          <form
            onSubmit={handleConfirmOrder}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start"
          >
            {/* Left Column: 3-Step Single-Page Accordion Sections */}
            <div className="lg:col-span-7 space-y-4 sm:space-y-5 min-w-0">
              {/* Step 1: Customer & Cascading 64-District -> Upazila Delivery Address */}
              <Card surface="bg" padding="md" className="checkout-card space-y-5">
                <div className="checkout-section-heading flex flex-wrap items-center justify-between gap-3 pb-4">
                  <div className="flex items-center gap-2">
                    <span className="checkout-step-number">
                      {locale === 'bn' ? '১' : '1'}
                    </span>
                    <h2 className="text-base font-bold text-ink">
                      {locale === 'bn'
                        ? 'গ্রাহকের তথ্য ও ডেলিভারি ঠিকানা'
                        : 'Customer details & delivery address'}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    {sessionStatus === 'anonymous' && (
                      <button
                        type="button"
                        onClick={() => openAuthModal({ mode: 'login' })}
                        className="inline-flex min-h-[36px] items-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-[var(--store-accent)] hover:text-[var(--store-accent)] transition-colors cursor-pointer"
                      >
                        {locale === 'bn' ? 'সাইন ইন করুন' : 'Sign in'}
                      </button>
                    )}
                    <MapPin className="w-4 h-4 text-muted" aria-hidden="true" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label={locale === 'bn' ? 'আপনার পূর্ণ নাম *' : 'Full Name *'}
                    placeholder={
                      locale === 'bn' ? 'আপনার পূর্ণ নাম লিখুন' : 'Enter your full name'
                    }
                    autoComplete="name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    required
                  />
                  <Input
                    label={
                      locale === 'bn'
                        ? 'মোবাইল নম্বর (১১ ডিজিট) *'
                        : 'Mobile Number (11 Digits) *'
                    }
                    placeholder="017XXXXXXXX / ০১৭XXXXXXXX"
                    type="tel" autoComplete="tel" inputMode="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    onBlur={() => {
                      const norm = normalizeBdPhone(customerPhone);
                      if (norm && cartItems.length > 0) {
                        void fetch('/api/cart/abandoned', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            customerPhone: norm,
                            customerName: customerName.trim(),
                            districtId,
                            items: cartItems.map((i) => ({
                              variantId: i.variantId,
                              quantity: i.quantity,
                            })),
                          }),
                        });
                      }
                    }}
                    required
                  />
                </div>

                {savedAddresses.length > 0 && <div className="space-y-1"><label htmlFor="saved-checkout-address" className="text-xs font-medium">{sessionStatus === 'authenticated' ? (locale === 'bn' ? 'অ্যাকাউন্টের সংরক্ষিত ঠিকানা বেছে নিন' : 'Choose from your saved addresses') : (locale === 'bn' ? 'সংরক্ষিত ঠিকানা (শুধু এই ব্রাউজারে)' : 'Saved address (this browser only)')}</label><select id="saved-checkout-address" className="w-full min-h-[44px] border border-border rounded bg-bg px-3 text-base sm:text-sm" defaultValue="" onChange={e => {
                  const address = savedAddresses.find(a => a.id === e.target.value);
                  if (!address) return;
                  const nextName = address.recipientName?.trim() || mainAccountIdentityRef.current.name;
                  const nextPhone = address.deliveryPhone?.trim() || mainAccountIdentityRef.current.phone;
                  if (nextName) setCustomerName(nextName);
                  if (nextPhone) setCustomerPhone(nextPhone);
                  setDistrictId(address.districtId); setDistrictConfirmed(true); setUpazilaId(address.upazilaId); setThanaConfirmed(true);
                  setStreetAddress(address.streetAddress); setLandmark(address.landmark);
                  const extractedArea =
                    address.area?.trim() ||
                    extractLocalityArea(address.recipientArea, address.streetAddress);
                  const dirDefaults = resolveDirectoryDefaultsForGeo({
                    districtId: address.districtId,
                    upazilaId: address.upazilaId,
                    existingPostCode: address.postCode,
                    existingArea: extractedArea,
                    existingPostOffice: address.postOffice,
                  });
                  setDivisionId(address.divisionId ?? getDivisionForDistrict(address.districtId)?.id ?? dirDefaults.divisionId);
                  setPostCode(address.postCode || dirDefaults.postCode);
                  setPostOffice(address.postOffice || dirDefaults.postOffice);
                  setLocalityArea(extractedArea || dirDefaults.area);
                }}><option value="">{locale === 'bn' ? 'ঠিকানা নির্বাচন করুন' : 'Choose an address'}</option>{savedAddresses.map(a => <option key={a.id} value={a.id}>{a.label}{a.isDefault ? (locale === 'bn' ? ' (ডিফল্ট)' : ' (Default)') : ''} — {a.streetAddress}{a.deliveryPhone ? ` · ${a.deliveryPhone}` : ''}</option>)}</select></div>}
                {sessionStatus === 'authenticated' && (
                  <p className="text-xs text-muted">
                    {locale === 'bn'
                      ? 'প্রয়োজনে অন্য কারও (যেমন পরিবার বা উপহারের) নাম ও মোবাইল নম্বর দিয়েও ডেলিভারি নিতে পারবেন — অর্ডার আপনার অ্যাকাউন্টেই সংরক্ষিত থাকবে।'
                      : 'You can enter a different recipient name and mobile number for family or gift deliveries — the order stays linked to your account.'}
                  </p>
                )}
                <Input type="email" autoComplete="email" maxLength={254} label={locale === 'bn' ? 'ইমেইল (ঐচ্ছিক)' : 'Email (optional)'} placeholder="name@example.com" value={customerEmail} onChange={e => setCustomerEmail(e.target.value)} />

                {/* Global Search + Cascading Division / District / Upazila / Area / Post Office / Post Code */}
                <BangladeshAddressPicker
                  variant="checkout"
                  locale={locale}
                  idPrefix="checkout"
                  divisionId={divisionId}
                  districtId={districtId}
                  upazilaId={upazilaId}
                  districtConfirmed={districtConfirmed}
                  thanaConfirmed={thanaConfirmed}
                  requireConfirmed={true}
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
                    if (patch.districtConfirmed !== undefined) {
                      setDistrictConfirmed(patch.districtConfirmed);
                    }
                    if (patch.thanaConfirmed !== undefined) {
                      setThanaConfirmed(patch.thanaConfirmed);
                    }
                  }}
                />

                <Input
                  label={
                    locale === 'bn'
                      ? 'স্ট্রিট অ্যাড্রেস (বাসা নং, রোড) *'
                      : 'Street Address (House No., Road) *'
                  }
                  placeholder={
                    locale === 'bn'
                      ? 'যেমন: বাসা ২৪, রোড ৭/এ, ফ্ল্যাট ৩বি'
                      : 'e.g. House 24, Road 7/A, Flat 3B'
                  }
                  autoComplete="street-address"
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  required
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label={
                      locale === 'bn'
                        ? 'পরিচিত ল্যান্ডমার্ক (ঐচ্ছিক কিন্তু দ্রুত ডেলিভারির জন্য সহায়ক)'
                        : 'Nearby Landmark (Recommended)'
                    }
                    placeholder={
                      locale === 'bn'
                        ? 'যেমন: সাত মসজিদ রোড ওভারব্রিজের পাশে'
                        : 'e.g. Near Satmasjid Road Overbridge'
                    }
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                  />
                  <Input
                    label={
                      locale === 'bn'
                        ? 'ডেলিভারি নোট (ঐচ্ছিক)'
                        : 'Delivery Note (Optional)'
                    }
                    placeholder={
                      locale === 'bn'
                        ? 'যেমন: ডেলিভারির আগে কল দিবেন'
                        : 'e.g. Call before delivery'
                    }
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                  />
                </div>

                {/* Live Address Quality Feedback Bar */}
                {streetAddress.trim().length > 0 && (
                  <div className="p-3 border border-border rounded-[var(--radius-md)] bg-surface flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      {addressQuality.score >= 85 ? (
                        <CheckCircle2
                          className="w-4 h-4 text-success shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertCircle
                          className="w-4 h-4 text-warning shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span className="text-ink font-medium">
                        {addressQuality.score >= 85
                          ? locale === 'bn'
                            ? 'ঠিকানাটি কুরিয়ার ডেলিভারির জন্য সম্পূর্ণ উপযুক্ত।'
                            : 'Address is complete for fast courier dispatch.'
                          : locale === 'bn'
                          ? 'দ্রুত ডেলিভারির জন্য বাড়ি/রোড নম্বর এবং পাশের পরিচিত স্থান (Landmark) উল্লেখ করুন।'
                          : 'Add house/road number and a landmark for faster delivery.'}
                      </span>
                    </div>
                    <Badge
                      status={addressQuality.score >= 85 ? 'success' : 'warning'}
                    >
                      {formatLocaleNumber(addressQuality.score, locale)}%
                    </Badge>
                  </div>
                )}
              </Card>

              {/* Step 2: Delivery Method Selection */}
              <Card surface="bg" padding="md" className="checkout-card space-y-5">
                <div className="checkout-section-heading flex items-center justify-between gap-3 pb-4">
                  <div className="flex items-center gap-2">
                    <span className="checkout-step-number">
                      {locale === 'bn' ? '২' : '2'}
                    </span>
                    <h2 className="text-base font-bold text-ink">
                      {locale === 'bn'
                        ? 'ডেলিভারি মাধ্যম নির্বাচন করুন'
                        : 'Choose delivery method'}
                    </h2>
                  </div>
                  <Truck className="w-4 h-4 text-muted" aria-hidden="true" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('courier')}
                    aria-pressed={deliveryMethod === 'courier'}
                    className={`checkout-choice p-3.5 text-left border rounded-[var(--radius-md)] cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                      deliveryMethod === 'courier'
                        ? 'border-ink bg-surface ring-1 ring-ink'
                        : 'border-border bg-bg hover:border-ink'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink">
                        {locale === 'bn'
                          ? 'কুরিয়ার হোম ডেলিভারি'
                          : 'Courier Home Delivery'}
                      </p>
                      <p className="text-xs text-muted mt-0.5">
                        {locale === 'bn' ? 'আপনার ঠিকানায় কুরিয়ার ডেলিভারি' : 'Courier delivery to your address'}
                      </p>
                    </div>
                    <span className="text-sm font-bold text-ink tabular-nums shrink-0 whitespace-nowrap">
                      {quoteReady && courierChargeCalc.isFreeDeliveryApplied
                        ? dict.common.freeDelivery
                        : formatPoishaToBdt(
                            courierChargeCalc.finalChargePoisha,
                            locale
                          )}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('post_office')}
                    aria-pressed={deliveryMethod === 'post_office'}
                    className={`checkout-choice p-3.5 text-left border rounded-[var(--radius-md)] cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                      deliveryMethod === 'post_office'
                        ? 'border-ink bg-surface ring-1 ring-ink'
                        : 'border-border bg-bg hover:border-ink'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink">
                        {locale === 'bn'
                          ? 'বাংলাদেশ ডাক বিভাগ (BD Post)'
                          : 'Bangladesh Post Office'}
                      </p>
                      <p className="text-xs text-muted mt-0.5">
                        {locale === 'bn'
                          ? 'সাশ্রয়ী সরকারি ডাক সার্ভিস'
                          : 'Economy Government Post'}
                      </p>
                    </div>
                    <span className="text-sm font-bold text-ink tabular-nums shrink-0 whitespace-nowrap">
                      {quoteReady && bdPostChargeCalc.isFreeDeliveryApplied
                        ? dict.common.freeDelivery
                        : formatPoishaToBdt(
                            bdPostChargeCalc.finalChargePoisha,
                            locale
                          )}
                    </span>
                  </button>
                </div>
              </Card>

              {/* Step 3: Payment Method (COD vs Manual bKash TrxID) */}
              <Card surface="bg" padding="md" className="checkout-card space-y-5">
                <div className="checkout-section-heading flex items-center justify-between gap-3 pb-4">
                  <div className="flex items-center gap-2">
                    <span className="checkout-step-number">
                      {locale === 'bn' ? '৩' : '3'}
                    </span>
                    <h2 className="text-base font-bold text-ink">
                      {locale === 'bn'
                        ? 'পেমেন্ট মাধ্যম নির্বাচন করুন'
                        : 'Choose payment method'}
                    </h2>
                  </div>
                  <CreditCard className="w-4 h-4 text-muted" aria-hidden="true" />
                </div>

                {/* Advance Courier Banner if products require it */}
                {hasItemRequiringAdvance && (
                  <div className="p-3.5 border border-[#B45309]/30 rounded-[var(--radius-md)] bg-[#FFFBEB] text-xs text-[#92400E] space-y-1">
                    <div className="flex items-center gap-2 font-bold">
                      <AlertCircle className="w-4 h-4 text-[#B45309] shrink-0" />
                      <span>
                        {locale === 'bn'
                          ? 'অগ্রিম কুরিয়ার চার্জ প্রযোজ্য'
                          : 'Advance Courier Charge Mandatory'}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      {locale === 'bn'
                        ? `এই অর্ডারের কুরিয়ার চার্জ ${formatPoishaToBdt(requiredAdvancePoisha, locale)} অগ্রিম বিকাশে জমা দিতে হবে। যাচাইয়ের পর অর্থ প্রাপ্তি নিশ্চিত হবে।`
                        : `Submit the advance courier charge of ${formatPoishaToBdt(requiredAdvancePoisha, locale)} via bKash. Payment remains pending until verified.`}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {paymentMethods.map(method => method.kind === 'cash' ? <button
                    key={method.code}
                    type="button"
                    disabled={hasItemRequiringAdvance}
                    onClick={() => setPaymentMethod(method.code)}
                    aria-pressed={effectivePaymentMethod === method.code}
                    className={`checkout-choice p-3.5 text-left border rounded-[var(--radius-md)] transition-colors ${
                      hasItemRequiringAdvance
                        ? 'opacity-50 cursor-not-allowed border-border bg-surface'
                        : effectivePaymentMethod === method.code
                        ? 'border-ink bg-surface ring-1 ring-ink cursor-pointer'
                        : 'border-border bg-bg hover:border-ink cursor-pointer'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <p className="text-sm font-bold text-ink">
                        {locale === 'bn' ? method.nameBn : method.nameEn}
                      </p>
                      {hasItemRequiringAdvance && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-danger/10 text-danger font-medium shrink-0">
                          {locale === 'bn' ? 'অগ্রিম প্রযোজ্য' : 'Advance Req'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                      {hasItemRequiringAdvance
                        ? locale === 'bn'
                          ? 'অগ্রিম কুরিয়ার চার্জের জন্য প্রযোজ্য নয়'
                          : 'Not available when advance courier is required'
                        : locale === 'bn' ? method.descriptionBn : method.descriptionEn}
                    </p>
                  </button> : <button
                    key={method.code}
                    type="button"
                    onClick={() => setPaymentMethod(method.code)}
                    aria-pressed={effectivePaymentMethod === method.code}
                    className={`checkout-choice p-3.5 text-left border rounded-[var(--radius-md)] cursor-pointer transition-colors ${
                      effectivePaymentMethod === method.code
                        ? 'border-[#E2136E] bg-[#E2136E]/5 ring-1 ring-[#E2136E]'
                        : 'border-border bg-bg hover:border-[#E2136E]/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <p className="text-sm font-bold text-[#E2136E]">
                        {locale === 'bn' ? method.nameBn : method.nameEn}
                      </p>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#E2136E]/10 text-[#E2136E] break-all">
                        {method.accountNumber}
                      </span>
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                      {locale === 'bn' ? method.descriptionBn : method.descriptionEn}
                    </p>
                  </button>)}

                </div>

                {/* MFS Send Money Guidance Box */}
                {quoteReady && isManualPayment && selectedPayment && (
                  <div className="p-3.5 sm:p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border pb-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                        <span className="px-2 py-0.5 text-xs font-bold rounded-md bg-ink text-bg shrink-0">
                          {locale === 'bn' ? selectedPayment.nameBn : selectedPayment.nameEn}</span>
                        <span className="text-xs text-muted">
                          {locale === 'bn'
                            ? 'পার্সোনাল সেন্ড মানি নম্বর:'
                            : 'Personal Send Money Number:'}
                        </span>
                        <span className="text-xs font-mono font-bold text-ink break-all">
                          {selectedPayment.accountNumber}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          const targetNum = selectedPayment.accountNumber;
                          try {
                            await navigator.clipboard.writeText(targetNum);
                            setCopiedMfsNumber(true);
                            window.setTimeout(() => setCopiedMfsNumber(false), 1500);
                          } catch {
                            setSubmitError('নম্বর কপি করা যায়নি। নম্বরটি নির্বাচন করে কপি করুন।');
                          }
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-border bg-bg text-ink hover:border-ink cursor-pointer shrink-0"
                      >
                        {copiedMfsNumber ? (
                          <Check className="w-3.5 h-3.5 text-success" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-muted" />
                        )}
                        <span>
                          {copiedMfsNumber
                            ? locale === 'bn'
                              ? 'কপি হয়েছে'
                              : 'Copied'
                            : locale === 'bn'
                            ? 'নম্বর কপি করুন'
                            : 'Copy Number'}
                        </span>
                      </button>
                    </div>

                    <div className="p-2.5 rounded-md bg-bg text-xs space-y-1 text-muted">
                      <p className="font-semibold text-ink">
                        {locale === 'bn'
                          ? selectedPayment.instructionBn
                          : selectedPayment.instructionEn}
                      </p>
                      <p className="text-[11px]">
                        {locale === 'bn'
                        ? `প্রদেয় ${suggestedManualPoisha < totalPayablePoisha ? 'অগ্রিম' : 'সম্পূর্ণ'}: ${formatPoishaToBdt(suggestedManualPoisha, locale)} | বাকি ${formatPoishaToBdt(Math.max(0, totalPayablePoisha - manualAmountPoisha), locale)} ডেলিভারির সময় প্রদেয় (COD)`
                        : `${suggestedManualPoisha < totalPayablePoisha ? 'Payable advance' : 'Payable in full'}: ${formatPoishaToBdt(suggestedManualPoisha, locale)} | Remaining ${formatPoishaToBdt(Math.max(0, totalPayablePoisha - manualAmountPoisha), locale)} on Delivery (COD)`}
                      </p>
                    </div>

                    <Input
                      label={locale === 'bn' ? 'বিকাশে পাঠানো টাকা (৳) *' : `Amount sent via ${selectedPayment.nameEn} (BDT) *`}
                      placeholder={uiText("যেমন: 120", locale)}
                      inputMode="decimal"
                      value={manualAmountTaka}
                      onChange={(e) => {
                        manualAmountTouched.current = true;
                        setManualAmountTaka(e.target.value);
                      }}
                      helperText={
                        locale === 'bn'
                          ? 'যত টাকা সেন্ড মানি করেছেন ঠিক ততটাই লিখুন — এই টাকা যাচাই করার পরই অর্ডার নিশ্চিত হবে।'
                          : 'Enter exactly the amount you sent \u2014 the order is confirmed only after it is verified.'
                      }
                      required
                    />
                    <Input
                      label={
                        locale === 'bn'
                          ? `${selectedPayment.nameBn} ট্রানজ্যাকশন আইডি (TrxID) *`
                          : `${selectedPayment.nameEn} Transaction ID (TrxID) *`
                      }
                      placeholder={uiText("যেমন: 9K28X91A", locale)}
                      value={manualPaymentTrxId}
                      onChange={(e) => setManualPaymentTrxId(e.target.value)}
                      required
                    />
                  </div>
                )}
              </Card>
            </div>

            {/* Right Column: Order Summary, Promo Code, & Confirm CTA */}
            <div className="lg:col-span-5 min-w-0 space-y-4 lg:sticky lg:top-24">
              <Card surface="surface" padding="md" className="checkout-card checkout-summary space-y-4">
                <h2 className="text-base font-bold text-ink border-b border-border pb-3">
                  {locale === 'bn'
                    ? `অর্ডার সামারি (${formatLocaleNumber(
                        cartItems.reduce((s, i) => s + i.quantity, 0),
                        locale
                      )} টি পণ্য)`
                    : `Order Summary (${cartItems.reduce(
                        (s, i) => s + i.quantity,
                        0
                      )} Items)`}
                </h2>

                <ul className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-bg max-h-80 overflow-y-auto">
                  {cartItems.map((item, index) => {
                    const quotedLine = quoteReady ? quote?.lines[index] : undefined;
                    const name = locale === 'bn' ? item.nameBn : item.nameEn;
                    const vTitle =
                      locale === 'bn'
                        ? item.variantTitleBn
                        : item.variantTitleEn;
                    return (
                      <li key={item.variantId} className="p-2.5 sm:p-3 flex gap-2.5 sm:gap-3">
                        <div className="relative w-14 h-14 shrink-0 border border-border rounded-[var(--radius-sm)] overflow-hidden bg-surface">
                          <img
                              src={productImageUrl(typeof item.imageUrl === 'string' ? item.imageUrl : null)}
                              onError={productImageFallback}
                              alt={name}
                              referrerPolicy="no-referrer"
                              className="object-cover" loading="lazy" decoding="async" style={{ position: 'absolute', height: '100%', width: '100%', inset: 0, color: 'transparent' }} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-ink truncate">
                            {name}
                          </p>
                          <p className="text-xs text-muted">{vTitle}</p>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center border border-border rounded-[var(--radius-sm)]">
                              <button
                                type="button"
                                onClick={() =>
                                  updateQuantity(
                                    item.variantId,
                                    item.quantity - 1
                                  )
                                }
                                aria-label={uiText("Decrease quantity", locale)}
                                className="min-h-11 min-w-11 flex items-center justify-center text-ink hover:bg-surface cursor-pointer"
                              >
                                <Minus className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <span className="px-2 text-xs font-bold tabular-nums">
                                {formatLocaleNumber(item.quantity, locale)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateQuantity(
                                    item.variantId,
                                    item.quantity + 1
                                  )
                                }
                                aria-label={uiText("Increase quantity", locale)}
                                className="min-h-11 min-w-11 flex items-center justify-center text-ink hover:bg-surface cursor-pointer"
                              >
                                <Plus className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-xs sm:text-sm font-bold text-ink tabular-nums">
                                {quotedLine ? formatMoney(quotedLine.lineSubtotalPoisha, locale) : '…'}
                              </span>
                              <button
                                type="button"
                                onClick={() => removeItem(item.variantId)}
                                aria-label={locale === 'bn' ? `${name} সরান` : `Remove ${name}`}
                                className="min-h-11 min-w-11 flex items-center justify-center text-muted hover:text-danger cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {/* Promo Code Box */}
                <div className="space-y-2 pt-1">
                  <label
                    htmlFor="promo-code-input"
                    className="block text-xs font-semibold text-ink"
                  >
                    {locale === 'bn'
                      ? 'প্রোমো কোড (যেমন: EID10 বা SAVE100)'
                      : 'Promo Code (e.g. EID10 or SAVE100)'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="promo-code-input"
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="EID10"
                      disabled={Boolean(appliedPromoCode)}
                      className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-sm font-mono uppercase bg-bg text-ink border border-border rounded-[var(--radius-md)]"
                    />
                    {appliedPromoCode ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="md"
                        className="min-h-[44px] shrink-0"
                        onClick={handleRemovePromo}
                      >
                        {dict.common.remove}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        className="min-h-[44px] shrink-0"
                        disabled={isCheckingPromo || !promoInput.trim()}
                        onClick={handleApplyPromo}
                        leftIcon={<Tag className="w-4 h-4" aria-hidden="true" />}
                      >
                        {dict.common.apply}
                      </Button>
                    )}
                  </div>
                  {promoMessage && (
                    <p
                      className={`text-xs font-medium ${
                        promoMessage.type === 'success'
                          ? 'text-success'
                          : 'text-danger'
                      }`}
                    >
                      {promoMessage.text}
                    </p>
                  )}
                </div>

                {/* Exact Poisha Breakdown */}
                <div className="space-y-2 border-t border-border pt-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted">{dict.common.subtotal}</span>
                    <span className="font-semibold text-ink tabular-nums">
                      {formatPoishaToBdt(subtotalPoisha, locale)}
                    </span>
                  </div>

                  {promoDiscountPoisha > 0 && (
                    <div className="flex items-center justify-between text-success">
                      <span>
                        {dict.common.discount} ({appliedPromoCode})
                      </span>
                      <span className="font-semibold tabular-nums">
                        -{formatPoishaToBdt(promoDiscountPoisha, locale)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="text-muted">
                      {dict.common.deliveryCharge} (
                      {districtConfirmed ? (locale === 'bn' ? selectedDistrict.name_bn : selectedDistrict.name_en) : (locale === 'bn' ? 'জেলা নির্বাচন করুন' : 'Choose district')}
                      )
                    </span>
                    <span className="font-semibold text-ink tabular-nums">
                      {quoteReady && activeDeliveryCalc.isFreeDeliveryApplied
                        ? dict.common.freeDelivery
                        : formatPoishaToBdt(
                            activeDeliveryCalc.finalChargePoisha,
                            locale
                          )}
                    </span>
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-2.5 text-base font-bold text-ink">
                    <span>{dict.common.total}</span>
                    <span className="text-lg tabular-nums">
                      {formatPoishaToBdt(totalPayablePoisha, locale)}
                    </span>
                  </div>

                  {(hasItemRequiringAdvance || isManualPayment) && (
                    <div className="pt-2 border-t border-dashed border-border/80 space-y-1 text-xs">
                      <div className="flex items-center justify-between text-[#B45309] font-medium">
                        <span>
                          {locale === 'bn'
                            ? 'অগ্রিম প্রদেয় (বিকাশ):'
                            : 'Advance Payable (bKash):'}
                        </span>
                        <span className="font-bold tabular-nums">
                          {formatPoishaToBdt(displayedAdvancePoisha, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-muted">
                        <span>
                          {locale === 'bn'
                            ? 'ডেলিভারির সময় প্রদেয় (COD):'
                            : 'Payable on Delivery (COD):'}
                        </span>
                        <span className="font-semibold text-ink tabular-nums">
                          {formatPoishaToBdt(
                            Math.max(0, totalPayablePoisha - displayedAdvancePoisha),
                            locale
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="checkout-reassurance flex items-start gap-2.5 rounded-xl p-3 text-xs leading-relaxed">
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{isManualPayment
                    ? (locale === 'bn' ? 'ম্যানুয়াল পেমেন্টের তথ্য যাচাইয়ের পর প্রাপ্তি নিশ্চিত করা হবে।' : 'Manual payment is confirmed after its details are verified.')
                    : (locale === 'bn' ? 'অর্ডার দেওয়ার পর আপনার অর্ডারের তথ্য ও অবস্থা দেখতে পারবেন।' : 'After placing your order, you can view its details and status.')}</p>
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="p-3 border border-danger rounded-[var(--radius-md)] bg-bg text-xs font-medium text-danger flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{submitError}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={isSubmitting || isCheckingPromo || !quoteReady || !selectedPayment || sessionStatus === 'loading' || sessionStatus === 'error'}
                  className="checkout-confirm w-full min-h-[50px] text-sm font-bold"
                  leftIcon={
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  }
                >
                  {isSubmitting
                    ? locale === 'bn'
                      ? 'অর্ডার প্রসেস হচ্ছে...'
                      : 'Processing Order...'
                    : `${dict.common.confirmOrder} (${formatPoishaToBdt(
                        totalPayablePoisha,
                        locale
                      )})`}
                </Button>
              </Card>
            </div>

            {/* Mobile Sticky Order Confirmation Bar (< 1024px) */}
            <div className="checkout-sticky storefront-action-bar lg:hidden fixed bottom-[calc(3.5rem+var(--safe-bottom))] md:bottom-0 left-0 right-0 z-30 px-3.5 py-2.5 sm:p-3 md:pb-[max(0.75rem,var(--safe-bottom))] bg-surface/95 backdrop-blur border-t border-border shadow-lg flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] sm:text-[11px] text-muted leading-none">{dict.common.total}</p>
                <p className="text-sm sm:text-base font-bold text-ink tabular-nums mt-0.5 truncate">
                  {formatPoishaToBdt(totalPayablePoisha, locale)}
                </p>
              </div>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isSubmitting || isCheckingPromo || !quoteReady || !selectedPayment || sessionStatus === 'loading' || sessionStatus === 'error'}
                className="min-h-[44px] px-4 font-bold shrink-0 whitespace-nowrap"
                leftIcon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
              >
                {isSubmitting
                  ? locale === 'bn'
                    ? 'প্রসেসিং...'
                    : 'Processing...'
                  : dict.common.confirmOrder}
              </Button>
            </div>
          </form>
        )}
      </div>
    </StorefrontShell>
  );
}
