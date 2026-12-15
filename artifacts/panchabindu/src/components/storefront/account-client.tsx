'use client';
import { fetchWithTimeout, isTimeoutError } from '@/lib/http/fetch-with-timeout';
import { localizedFetch as fetch } from '@/lib/i18n/localized-fetch';
import { uiText } from '@/lib/i18n/ui-text';
import { analyticsEnabled, getAnalyticsVisitorId, getConsent } from '@/lib/analytics/tracker';



// src/components/storefront/account-client.tsx
// Professional Customer Account & User ID Dashboard:
//   - Customer Profile Banner with Avatar, User ID, and Quick Stats
//   - Tabbed Navigation: Order Tracking, Account Orders, Saved Addresses, Wishlist
//   - 1-Click Reorder, Address Management, & Live Order Status Lookup

import { localizedField } from '@/lib/i18n/ui-text';
import * as React from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { usePageDataRefresh } from '@/lib/page-data/context';
import {
  Heart,
  ArrowRight,
  Trash2,
  RotateCcw,
  CheckCircle2,
  LogOut,
  Copy,
  Check,
  Plus,
  Phone,
  Mail,
  MapPin,
  Eye,
  EyeOff,
  ContactRound,
  ShieldCheck,
  Download,
  Loader2,
  Package,
  Truck,
  Clock,
  XCircle,
  Search,
  FileText,
  UserRound,
} from 'lucide-react';
import { AccountSecurity } from '@/components/security/account-security';
import type {
  CategoryRecord,
  PublicOrderTrackingDTO,
  PublicSafeSiteSettingsDTO,
} from '@/lib/db/repository';
import type { StorefrontProductDTO } from '@/types/domain';
import type { OrderStatus } from '@/types/database.types';
import {
  getDistrictById,
  getUpazilaById,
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
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import { useLocaleStore } from '@/store/use-locale-store';
import { ForgotPasswordForm } from '@/components/auth/forgot-password';
import { useCartStore } from '@/store/use-cart-store';
import { useWishlistStore } from '@/store/use-wishlist-store';
import { EmptyState } from '../ui/primitives';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { BangladeshAddressPicker } from '../geo/bangladesh-address-picker';
import { ProductCard } from './product-card';
import { StorefrontShell } from './storefront-shell';

type CustomerAccountOrder = PublicOrderTrackingDTO & {
  reviewProducts?: Array<{ slug: string; name: string }>;
  streetAddress?: string;
  landmark?: string | null;
  paymentTransactions?: Array<{
    trxId: string;
    provider: string;
    amountPoisha: number;
    status: string;
    submittedAt: string;
  }>;
};

function getAccountOrderStatusMeta(
  status: OrderStatus,
  locale: 'bn' | 'en',
): {
  label: string;
  toneClass: string;
  Icon: typeof Clock;
} {
  const bnMap: Record<string, string> = {
    pending_confirmation: 'নিশ্চিতকরণ বাকি',
    confirmed: 'নিশ্চিত',
    packed: 'প্যাকিং সম্পন্ন',
    shipped: 'প্রেরিত',
    out_for_delivery: 'ডেলিভারির পথে',
    delivered: 'ডেলিভারি সম্পন্ন',
    cancelled: 'বাতিল',
    return_initiated: 'রিটার্ন প্রক্রিয়াধীন',
    returned: 'ফেরত',
  };
  const enMap: Record<string, string> = {
    pending_confirmation: 'Pending confirmation',
    confirmed: 'Confirmed',
    packed: 'Packed',
    shipped: 'Dispatched',
    out_for_delivery: 'Out for delivery',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
    return_initiated: 'Return in progress',
    returned: 'Returned',
  };

  const label = (locale === 'bn' ? bnMap[status] : enMap[status]) ?? status.replaceAll('_', ' ');

  if (status === 'delivered' || status === 'confirmed') {
    return { label, toneClass: 'text-[#15803D]', Icon: CheckCircle2 };
  }
  if (status === 'cancelled' || status === 'return_initiated' || status === 'returned') {
    return { label, toneClass: 'text-[#B91C1C]', Icon: XCircle };
  }
  if (status === 'shipped' || status === 'out_for_delivery') {
    return { label, toneClass: 'text-[var(--store-terracotta)]', Icon: Truck };
  }
  if (status === 'packed') {
    return { label, toneClass: 'text-ink', Icon: Package };
  }
  return { label, toneClass: 'text-[#B45309]', Icon: Clock };
}

export interface SavedCustomerAddress {
  id: string;
  label: string;
  divisionId?: number;
  districtId: number;
  upazilaId: number;
  area?: string;
  postCode?: string;
  postOffice?: string;
  recipientCity?: string;
  recipientZone?: string;
  recipientArea?: string;
  streetAddress: string;
  landmark: string;
}

export interface AccountClientProps {
  siteSettings: PublicSafeSiteSettingsDTO;
  categories: CategoryRecord[];
  products: StorefrontProductDTO[];
}

export function AccountClient({
  siteSettings,
  categories,
  products,
}: AccountClientProps) {
  const [, navigate] = useLocation();
  const searchString = useSearch();
  const refreshPageData = usePageDataRefresh();
  const queryClient = useQueryClient();
  const locale = useLocaleStore((s) => s.locale);
  const dict = useLocaleStore((s) => s.t());

  const wishlistIds = useWishlistStore((s) => s.productIds);
  const clearWishlist = useWishlistStore((s) => s.clearWishlist);
  const addItem = useCartStore((s) => s.addItem);
  const setCartOpen = useCartStore((s) => s.setDrawerOpen);

  const [activeTab, setActiveTab] = React.useState<
    'tracking' | 'orders' | 'addresses' | 'wishlist'
  >(() => {
    const tab = new URLSearchParams(searchString).get('tab');
    return tab === 'orders' || tab === 'addresses' || tab === 'wishlist' || tab === 'tracking'
      ? tab
      : 'orders';
  });

  React.useEffect(() => {
    const tab = new URLSearchParams(searchString).get('tab');
    if (tab === 'orders' || tab === 'addresses' || tab === 'wishlist' || tab === 'tracking') {
      setActiveTab(tab);
    } else {
      setActiveTab('orders');
    }
  }, [searchString]);

  const [deliveryProfile, setDeliveryProfile] = React.useState<{
    customerName: string;
    customerPhone: string;
    customerEmail: string | null;
    divisionId?: number;
    districtId?: number;
    upazilaId?: number;
    postCode?: string;
    postOffice?: string;
    recipientCity?: string;
    recipientZone?: string;
    recipientArea?: string;
    streetAddress: string;
    landmark: string;
  } | null>(null);
  const [personalSaving, setPersonalSaving] = React.useState(false);
  const [personalFeedback, setPersonalFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [profileSaving, setProfileSaving] = React.useState(false);
  const [profileFeedback, setProfileFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [profName, setProfName] = React.useState('');
  const [profPhone, setProfPhone] = React.useState('');
  const [profEmail, setProfEmail] = React.useState('');
  const [profDivisionId, setProfDivisionId] = React.useState<number>(6);
  const [profDistrictId, setProfDistrictId] = React.useState<number>(47);
  const [profUpazilaId, setProfUpazilaId] = React.useState<number>(365);
  const [profLocalityArea, setProfLocalityArea] = React.useState('Dhanmondi');
  const [profPostOffice, setProfPostOffice] = React.useState('Jigatola TSO');
  const [profPostCode, setProfPostCode] = React.useState('1209');
  const [profStreet, setProfStreet] = React.useState('');
  const [profLandmark, setProfLandmark] = React.useState('');
  const [orderLookupNo, setOrderLookupNo] = React.useState('');
  const [recentOrders, setRecentOrders] = React.useState<string[]>([]);

  const [loginPhone, setLoginPhone] = React.useState('');
  const [registerPhone, setRegisterPhone] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [registering, setRegistering] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [verifiedPhone, setVerifiedPhone] = React.useState<string | null>(null);
  // Signed-in state must not depend on a phone number: email accounts have no phone yet.
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [accountPromptOpen, setAccountPromptOpen] = React.useState(false);
  const [showAuthForm, setShowAuthForm] = React.useState(() => Boolean(new URLSearchParams(searchString).get('returnTo')));
  const [pendingTab, setPendingTab] = React.useState<'tracking' | 'orders' | 'addresses'>('orders');
  const [authBypassed, setAuthBypassed] = React.useState(false);
  const [totpEnabled, setTotpEnabled] = React.useState(false);
  const [mfaChallengeToken, setMfaChallengeToken] = React.useState<string | null>(null);
  const [mfaCode, setMfaCode] = React.useState('');
  const [customerOrders, setCustomerOrders] = React.useState<CustomerAccountOrder[]>([]);
  const [orderFilter, setOrderFilter] = React.useState<'all' | 'active' | 'delivered' | 'closed'>('all');
  const [orderSearchQuery, setOrderSearchQuery] = React.useState('');
  const [downloadingInvoiceOrderNo, setDownloadingInvoiceOrderNo] = React.useState<string | null>(null);
  const [invoiceError, setInvoiceError] = React.useState<{ orderNo: string; message: string } | null>(null);
  const [reorderNotice, setReorderNotice] = React.useState<string | null>(null);
  const [authLoading, setAuthLoading] = React.useState(false);
  const [sessionLoading, setSessionLoading] = React.useState(true);
  const [sessionRetry, setSessionRetry] = React.useState(0);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);

  // Saved Delivery Addresses
  const [savedAddresses, setSavedAddresses] = React.useState<
    SavedCustomerAddress[]
  >([]);
  const [isAddAddressOpen, setIsAddAddressOpen] = React.useState(false);
  const [addrLabel, setAddrLabel] = React.useState('');
  const [addrDivisionId, setAddrDivisionId] = React.useState<number>(6);
  const [addrDistrictId, setAddrDistrictId] = React.useState<number>(47);
  const [addrUpazilaId, setAddrUpazilaId] = React.useState<number>(365);
  const [addrLocalityArea, setAddrLocalityArea] = React.useState('Dhanmondi');
  const [addrPostOffice, setAddrPostOffice] = React.useState('Jigatola TSO');
  const [addrPostCode, setAddrPostCode] = React.useState('1209');
  const [addrStreet, setAddrStreet] = React.useState('');
  const [addrLandmark, setAddrLandmark] = React.useState('');
  const [isCopiedId, setIsCopiedId] = React.useState(false);

  const profCourier = React.useMemo(
    () =>
      deriveCourierFieldsFromAddress({
        districtId: profDistrictId,
        upazilaId: profUpazilaId,
        area: profLocalityArea,
        streetAddress: profStreet,
        postCode: profPostCode,
      }),
    [profDistrictId, profUpazilaId, profLocalityArea, profStreet, profPostCode]
  );

  const addrCourier = React.useMemo(
    () =>
      deriveCourierFieldsFromAddress({
        districtId: addrDistrictId,
        upazilaId: addrUpazilaId,
        area: addrLocalityArea,
        streetAddress: addrStreet,
        postCode: addrPostCode,
      }),
    [addrDistrictId, addrUpazilaId, addrLocalityArea, addrStreet, addrPostCode]
  );

  // Policy-Aware Return Request State (Phase 6 Section 9.3)
  const [returnTargetOrderNo, setReturnTargetOrderNo] = React.useState<string | null>(null);
  const [returnReasonCode, setReturnReasonCode] = React.useState<
    'damaged_in_transit' | 'wrong_item_sent' | 'quality_defect' | 'size_or_variant_mismatch'
  >('quality_defect');
  const [returnDetailsBn, setReturnDetailsBn] = React.useState('');
  const [returnSubmitting, setReturnSubmitting] = React.useState(false);
  const [returnFeedback, setReturnFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const wishlistedProducts = products.filter((p) =>
    wishlistIds.includes(p.productId)
  );

  React.useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    const sessionTimer = window.setTimeout(
      () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
      15_000,
    );
    setSessionLoading(true);
    fetch('/api/account/orders', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Account unavailable');
        const data = await response.json() as {
          authenticated?: boolean;
          authBypassed?: boolean;
          customerPhone?: string;
          customerEmail?: string | null;
          identifier?: string;
          totpEnabled?: boolean;
          deliveryProfile?: {
            customerName: string;
            customerPhone: string;
            customerEmail: string | null;
            divisionId?: number;
            districtId?: number;
            upazilaId?: number;
            postCode?: string;
            postOffice?: string;
            recipientCity?: string;
            recipientZone?: string;
            recipientArea?: string;
            streetAddress: string;
            landmark: string;
          } | null;
          orders?: PublicOrderTrackingDTO[];
        };
        if (controller.signal.aborted) return;
        if (!data.authenticated) {
          // A session may have expired since this page was last loaded. Never
          // keep showing the previous customer's data after the server says guest.
          setVerifiedPhone(null);
          setIsAuthenticated(false);
          setCustomerOrders([]);
          setDeliveryProfile(null);
          setAuthBypassed(false);
          setTotpEnabled(false);
          return;
        }
        if (typeof data.customerPhone === 'string') {
          setVerifiedPhone(data.identifier || data.customerPhone);
          setIsAuthenticated(true);
          setAuthBypassed(Boolean(data.authBypassed));
          setTotpEnabled(Boolean(data.totpEnabled));
          setLoginPhone(data.identifier || data.customerPhone);
          setCustomerOrders(Array.isArray(data.orders) ? data.orders : []);
          const prof = data.deliveryProfile ?? null;
          setDeliveryProfile(prof);
          setProfPhone(prof?.customerPhone || data.customerPhone || '');
          setProfEmail(prof?.customerEmail || data.customerEmail || '');
          if (prof) {
            const dId = prof.districtId ?? 47;
            const uId =
              prof.upazilaId ?? getThanasByDistrict(dId)[0]?.id ?? 365;
            const extractedArea = extractLocalityArea(
              prof.recipientArea,
              prof.streetAddress
            );
            const dirDefaults = resolveDirectoryDefaultsForGeo({
              districtId: dId,
              upazilaId: uId,
              existingPostCode: prof.postCode,
              existingArea: extractedArea,
              existingPostOffice: prof.postOffice,
            });
            setProfName(prof.customerName || '');
            setProfDivisionId(
              prof.divisionId ??
                getDivisionForDistrict(dId)?.id ??
                dirDefaults.divisionId
            );
            setProfDistrictId(dId);
            setProfUpazilaId(uId);
            setProfLocalityArea(extractedArea || dirDefaults.area);
            setProfPostOffice(prof.postOffice || dirDefaults.postOffice);
            setProfPostCode(prof.postCode || dirDefaults.postCode);
            setProfStreet(prof.streetAddress || '');
            setProfLandmark(prof.landmark || '');
          }
        }
      })
      .catch(() => {
        if (!disposed) setAuthError(locale === 'bn' ? 'অ্যাকাউন্টের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।' : 'Could not load your account. Please try again.');
      }).finally(() => { window.clearTimeout(sessionTimer); if (!disposed) setSessionLoading(false); });
    const frame = window.requestAnimationFrame(() => {
      try {
        const recent: unknown = JSON.parse(window.localStorage.getItem('bg_recent_orders') ?? '[]');
        if (Array.isArray(recent)) setRecentOrders(recent.filter((value): value is string => typeof value === 'string').slice(0, 10));
        const addresses: unknown = JSON.parse(window.localStorage.getItem('bg_saved_addresses') ?? '[]');
        if (Array.isArray(addresses)) setSavedAddresses(addresses.filter((value): value is SavedCustomerAddress => Boolean(value && typeof value === 'object' && typeof value.id === 'string' && typeof value.label === 'string' && typeof value.streetAddress === 'string' && typeof value.landmark === 'string' && Number.isInteger(value.districtId) && Number.isInteger(value.upazilaId))));
      } catch {
        setAuthError('এই ব্রাউজারে সংরক্ষিত তথ্য পড়া যায়নি।');
      }
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'orders' || tab === 'addresses' || tab === 'wishlist' || tab === 'tracking') setActiveTab(tab);
    });
    return () => { disposed = true; window.clearTimeout(sessionTimer); controller.abort(); window.cancelAnimationFrame(frame); };
  }, [sessionRetry, locale]);

  React.useEffect(() => {
    if (sessionLoading || isAuthenticated) return;
    const tab = new URLSearchParams(searchString).get('tab');
    if (tab === 'tracking' || tab === 'orders' || tab === 'addresses') {
      setPendingTab(tab);
      setActiveTab('wishlist');
      setShowAuthForm(false);
      setAccountPromptOpen(true);
    } else if (!new URLSearchParams(searchString).get('returnTo')) {
      setActiveTab('wishlist');
    }
  }, [searchString, sessionLoading, isAuthenticated]);

  const selectAccountTab = (tab: 'tracking' | 'orders' | 'addresses' | 'wishlist') => {
    if (tab === 'wishlist') { setShowAuthForm(false); setActiveTab(tab); return; }
    if (!isAuthenticated) {
      if (!sessionLoading) { setPendingTab(tab); setAccountPromptOpen(true); }
      return;
    }
    setShowAuthForm(false);
    setActiveTab(tab);
  };

  const handleCopyUserId = async () => {
    if (!verifiedPhone) return;
    try {
      await navigator.clipboard.writeText(verifiedPhone);
      setIsCopiedId(true);
      setTimeout(() => setIsCopiedId(false), 1500);
    } catch {
      setAuthError('কপি করা যায়নি। নম্বরটি নির্বাচন করে কপি করুন।');
    }
  };

  const handleLogout = async () => {
    if (authLoading) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      const response = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
      const data = await response.json() as { success?: boolean };
      if (!response.ok || !data.success) throw new Error('Logout failed');
      queryClient.removeQueries({ predicate: query => query.queryKey[0] === 'page-data' && String(query.queryKey[1]).startsWith('/order-tracking') });
      setVerifiedPhone(null);
      setIsAuthenticated(false);
      setActiveTab('wishlist');
      setShowAuthForm(false);
      setAuthBypassed(false);
      setTotpEnabled(false);
      setMfaChallengeToken(null);
      setMfaCode('');
      setLoginPhone('');
      setCustomerOrders([]);
      setDeliveryProfile(null);
      setProfName('');
      setProfPhone('');
      setProfEmail('');
      setProfStreet('');
      setProfLandmark('');
      setProfLocalityArea('');
      setProfPostOffice('');
      setProfPostCode('');
      setRecentOrders([]);
      setSavedAddresses([]);
      try {
        window.localStorage.removeItem('bg_recent_orders');
        window.localStorage.removeItem('bg_saved_addresses');
      } catch {
        // ignore storage errors
      }
      setPassword('');
      refreshPageData();
    } catch {
      setAuthError('লগআউট করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleTrackOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = orderLookupNo.trim();
    if (clean) {
      navigate(`/order-tracking/${encodeURIComponent(clean)}`);
    }
  };

  const handlePasswordAuth = async (e: React.FormEvent) => {
    e.preventDefault(); setAuthError(null); setAuthNotice(null); setAuthLoading(true);
    try {
      const identifier = loginPhone.trim();
      // Consent-gated: only a consented browser hands over its anonymous visitor id, so the
      // server can attribute already-stored events to this account. The choice only labels the
      // server-side record ("accepted" vs "chose"); the consent cookie remains the gate.
      const analyticsVid = analyticsEnabled() ? getAnalyticsVisitorId() : null;
      const analyticsFields = analyticsVid
        ? { vid: analyticsVid, consentChoice: getConsent()?.choice === 'choose' ? ('choose' as const) : ('accept' as const) }
        : {};
      // Email is mandatory for every account (it is the only self-service recovery channel).
      if (!mfaChallengeToken && registering && !identifier.includes('@')) {
        setAuthError(locale === 'bn' ? 'অ্যাকাউন্ট খুলতে ইমেইল ঠিকানা আবশ্যক।' : 'An email address is required to create an account.');
        setAuthLoading(false);
        return;
      }
      const payload = mfaChallengeToken
        ? { action: 'verify_mfa_login', mfaChallengeToken, totpCode: mfaCode.trim(), ...analyticsFields }
        : registering
        ? { action: 'register', email: identifier, ...(registerPhone.trim() ? { phone: registerPhone.trim() } : {}), password, ...analyticsFields }
        : { action: 'login', identifier, password, ...analyticsFields };
      const res = await fetchWithTimeout('/api/account/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json() as {
        success: boolean;
        requiresTotp?: boolean;
        mfaChallengeToken?: string;
        totpEnabled?: boolean;
        errorBn?: string;
        errorEn?: string;
        customerPhone?: string;
        identifier?: string;
        deliveryProfile?: { customerName: string; customerPhone: string; customerEmail: string | null; divisionId?: number; districtId?: number; upazilaId?: number; postOffice?: string; postCode?: string; recipientCity?: string; recipientZone?: string; recipientArea?: string; streetAddress: string; landmark: string } | null;
        orders?: PublicOrderTrackingDTO[];
      };
      if (data.requiresTotp && data.mfaChallengeToken) {
        setMfaChallengeToken(data.mfaChallengeToken);
        setMfaCode('');
        setAuthNotice(data.errorBn || (locale === 'bn' ? 'আপনার অথেনটিকেটর অ্যাপ থেকে ৬ সংখ্যার 2FA কোড দিন।' : 'Enter the 6-digit 2FA code from your authenticator app.'));
        return;
      }
      if (!res.ok || !data.success) setAuthError((locale === 'bn' ? data.errorBn : data.errorEn) ?? (locale === 'bn' ? 'লগইন করা যায়নি।' : 'Unable to sign in.'));
      else {
        queryClient.removeQueries({ predicate: query => query.queryKey[0] === 'page-data' && String(query.queryKey[1]).startsWith('/order-tracking') });
        setVerifiedPhone(data.identifier || identifier);
        setIsAuthenticated(true);
        setAccountPromptOpen(false);
        setShowAuthForm(false);
        setActiveTab(pendingTab);
        setTotpEnabled(Boolean(data.totpEnabled));
        setMfaChallengeToken(null);
        setMfaCode('');
        setCustomerOrders(data.orders ?? []);
        const prof = data.deliveryProfile ?? null;
        setDeliveryProfile(prof);
        setProfName(prof?.customerName || '');
        setProfPhone(prof?.customerPhone || data.customerPhone || (identifier.includes('@') ? '' : identifier));
        setProfEmail(prof?.customerEmail || (identifier.includes('@') ? identifier : ''));
        if (prof) {
          const dId = prof.districtId ?? 47;
          const uId = prof.upazilaId ?? getThanasByDistrict(dId)[0]?.id ?? 365;
          const extractedArea = extractLocalityArea(
            prof.recipientArea,
            prof.streetAddress
          );
          const dirDefaults = resolveDirectoryDefaultsForGeo({
            districtId: dId,
            upazilaId: uId,
            existingPostCode: prof.postCode,
            existingArea: extractedArea,
            existingPostOffice: prof.postOffice,
          });
          setProfDivisionId(
            prof.divisionId ??
              getDivisionForDistrict(dId)?.id ??
              dirDefaults.divisionId
          );
          setProfDistrictId(dId);
          setProfUpazilaId(uId);
          setProfLocalityArea(extractedArea || dirDefaults.area);
          setProfPostOffice(prof.postOffice || dirDefaults.postOffice);
          setProfPostCode(prof.postCode || dirDefaults.postCode);
          setProfStreet(prof.streetAddress || '');
          setProfLandmark(prof.landmark || '');
        } else {
          setProfStreet('');
          setProfLandmark('');
          setProfLocalityArea('');
          setProfPostOffice('');
          setProfPostCode('');
        }
        setPassword('');
        setShowPassword(false);
        refreshPageData();
        const params = new URLSearchParams(window.location.search);
        if (params.get('returnTo') === 'checkout') navigate('/checkout');
        else if (params.get('returnTo') === 'tracking') {
          const reference = params.get('orderNo') || '';
          navigate(reference ? `/order-tracking/${encodeURIComponent(reference)}` : '/order-tracking');
        }
      }
    } catch (error) { setAuthError(isTimeoutError(error)
      ? 'সার্ভার সময়মতো সাড়া দেয়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
      : locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' : 'Network error. Please try again.'); }
    finally { setAuthLoading(false); }
  };

  const handleSubmitReturnRequest = async (ord: PublicOrderTrackingDTO) => {
    setReturnFeedback(null);
    setReturnSubmitting(true);
    try {
      const res = await fetch('/api/orders/return-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNo: ord.orderNo,
          secureTrackingToken: ord.secureTrackingToken,
          reasonCode: returnReasonCode,
          detailsBn: returnDetailsBn,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        messageBn: string;
        newStatus?: string;
      };
      if (!res.ok || !data.success) {
        setReturnFeedback({
          type: 'error',
          text: data.messageBn ?? 'রিটার্ন অনুরোধ পাঠানো যায়নি।',
        });
      } else {
        setReturnFeedback({
          type: 'success',
          text: data.messageBn,
        });
        setCustomerOrders((prev) =>
          prev.map((o) =>
            o.orderNo === ord.orderNo
              ? { ...o, status: 'return_initiated' }
              : o
          )
        );
        setReturnTargetOrderNo(null);
        setReturnDetailsBn('');
      }
    } catch {
      setReturnFeedback({
        type: 'error',
        text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।',
      });
    } finally {
      setReturnSubmitting(false);
    }
  };

  const handleDownloadInvoice = async (orderNo: string) => {
    if (downloadingInvoiceOrderNo) return;
    setInvoiceError(null);
    setDownloadingInvoiceOrderNo(orderNo);
    try {
      const response = await globalThis.fetch(
        `/api/account/orders/${encodeURIComponent(orderNo)}/invoice`,
        {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: { 'Accept-Language': locale },
        },
      );
      if (!response.ok) {
        let message =
          locale === 'bn'
            ? 'ইনভয়েস ডাউনলোড করা যায়নি। পরে আবার চেষ্টা করুন।'
            : 'Could not download invoice. Please try again.';
        try {
          const payload = (await response.json()) as { errorBn?: string; errorEn?: string };
          message = (locale === 'bn' ? payload.errorBn : payload.errorEn) || payload.errorBn || payload.errorEn || message;
        } catch {
          // Keep localized fallback message when body is non-JSON.
        }
        setInvoiceError({ orderNo, message });
        return;
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        setInvoiceError({
          orderNo,
          message: locale === 'bn' ? 'ইনভয়েস ফাইলটি খালি পাওয়া গেছে।' : 'Invoice file was empty.',
        });
        return;
      }

      const disposition = response.headers.get('content-disposition') ?? '';
      const matchedName = disposition.match(/filename="([^"]+)"/i)?.[1];
      const fileName = matchedName || `invoice-${orderNo}.pdf`;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
    } catch {
      setInvoiceError({
        orderNo,
        message:
          locale === 'bn'
            ? 'নেটওয়ার্ক ত্রুটির কারণে ইনভয়েস ডাউনলোড হয়নি। আবার চেষ্টা করুন।'
            : 'Network error while downloading invoice. Please try again.',
      });
    } finally {
      setDownloadingInvoiceOrderNo(null);
    }
  };

  const handleReorder = (order: PublicOrderTrackingDTO) => {
    setReorderNotice(null);
    let addedCount = 0;
    for (const line of order.items) {
      for (const prod of products) {
        const variant = prod.variants.find((v) => v.publicSku === line.publicSku);
        if (variant && variant.stockAvailable > 0) {
          addItem(
            {
              productId: prod.productId,
              variantId: variant.variantId,
              slug: prod.slug,
              nameBn: prod.nameBn,
              nameEn: prod.nameEn,
              variantTitleBn: variant.titleBn,
              variantTitleEn: variant.titleEn,
              publicSku: variant.publicSku,
              imageUrl: variant.imageUrl ?? prod.images[0] ?? null,
              unitSalePricePoisha: variant.salePricePoisha,
              compareAtPricePoisha: variant.compareAtPricePoisha,
              weightGrams: variant.weightGrams,
              maxStockAvailable: variant.stockAvailable,
              isFreeDeliveryProduct: prod.isFreeDelivery,
            },
            Math.min(line.quantity, variant.stockAvailable)
          );
          addedCount += 1;
        }
      }
    }
    if (addedCount > 0) {
      setCartOpen(true);
    } else {
      setReorderNotice(
        locale === 'bn'
          ? 'এই অর্ডারের পণ্যগুলো বর্তমানে স্টকে নেই।'
          : 'Items from this order are currently out of stock.',
      );
    }
  };

  const handleSavePersonalProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    // Backend requires customerName min 2 chars; never fail silently.
    if (profName.trim().length < 2) {
      setPersonalFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে।'
            : 'Full name must be at least 2 characters.',
      });
      return;
    }
    setPersonalSaving(true);
    setPersonalFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_personal_profile',
          customerName: profName.trim(),
          customerPhone: profPhone.trim() || undefined,
          customerEmail: profEmail.trim() || null,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        deliveryProfile?: typeof deliveryProfile;
      };
      if (!res.ok || !data.success) {
        setPersonalFeedback({
          type: 'error',
          text:
            data.errorBn ??
            (locale === 'bn'
              ? 'ব্যক্তিগত তথ্য সেভ করা যায়নি।'
              : 'Could not update personal details.'),
        });
      } else {
        if (data.deliveryProfile) {
          setDeliveryProfile(data.deliveryProfile);
          setProfName(data.deliveryProfile.customerName || profName.trim());
          setProfPhone(data.deliveryProfile.customerPhone || profPhone.trim());
          setProfEmail(data.deliveryProfile.customerEmail || '');
        }
        setPersonalFeedback({
          type: 'success',
          text:
            locale === 'bn'
              ? 'আপনার নাম, মোবাইল নম্বর ও ইমেইল সংরক্ষিত হয়েছে।'
              : 'Your name, mobile number, and email have been updated.',
        });
      }
    } catch {
      setPersonalFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।'
            : 'Network error. Please try again.',
      });
    } finally {
      setPersonalSaving(false);
    }
  };

  const handleSaveDefaultProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    // Backend requires streetAddress min 6 chars (zod min(6)); validate before
    // submitting so the shopper gets a clear localized message instead of a
    // generic 400 from the server.
    if (profStreet.trim().length < 6) {
      setProfileFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'বিস্তারিত ঠিকানা কমপক্ষে ৬ অক্ষরের হতে হবে (বাসা/রোড/এলাকা সহ লিখুন)।'
            : 'Street address must be at least 6 characters (include house, road and area).',
      });
      return;
    }
    setProfileSaving(true);
    setProfileFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_delivery_profile',
          customerName: profName.trim() || deliveryProfile?.customerName || 'গ্রাহক',
          customerPhone: profPhone.trim() || undefined,
          customerEmail: profEmail.trim() || null,
          divisionId: profDivisionId,
          districtId: profDistrictId,
          upazilaId: profUpazilaId,
          postCode: profPostCode.trim() || profCourier.postCode,
          postOffice: profPostOffice.trim() || undefined,
          recipientCity: profCourier.recipientCity,
          recipientZone: profCourier.recipientZone,
          recipientArea: profCourier.recipientArea,
          streetAddress: profStreet.trim(),
          landmark: profLandmark.trim(),
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        deliveryProfile?: typeof deliveryProfile;
      };
      if (!res.ok || !data.success) {
        setProfileFeedback({
          type: 'error',
          text:
            data.errorBn ??
            (locale === 'bn'
              ? 'ডিফল্ট ঠিকানা সেভ করা যায়নি।'
              : 'Could not save default delivery address.'),
        });
      } else {
        if (data.deliveryProfile) {
          setDeliveryProfile(data.deliveryProfile);
        }
        setProfileFeedback({
          type: 'success',
          text:
            locale === 'bn'
              ? 'আপনার ডিফল্ট ডেলিভারি ঠিকানা সংরক্ষিত হয়েছে। পরবর্তী অর্ডারে এটি অটো-ফিল হবে।'
              : 'Your default delivery address has been saved and will auto-fill at checkout.',
        });
      }
    } catch {
      setProfileFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।'
            : 'Network error. Please try again.',
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSaveAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrStreet.trim()) return;
    const next: SavedCustomerAddress[] = [
      {
        id: `addr-${Date.now()}`,
        label: addrLabel.trim() || (locale === 'bn' ? 'ডেলিভারি ঠিকানা' : 'Delivery Address'),
        divisionId: addrDivisionId,
        districtId: addrDistrictId,
        upazilaId: addrUpazilaId,
        area: addrLocalityArea.trim() || undefined,
        postOffice: addrPostOffice.trim() || undefined,
        postCode: addrPostCode.trim() || addrCourier.postCode,
        recipientCity: addrCourier.recipientCity,
        recipientZone: addrCourier.recipientZone,
        recipientArea: addrCourier.recipientArea,
        streetAddress: addrStreet.trim(),
        landmark: addrLandmark.trim(),
      },
      ...savedAddresses,
    ];
    setSavedAddresses(next);
    setAddrLabel('');
    setAddrStreet('');
    setAddrLandmark('');
    setIsAddAddressOpen(false);
    try {
      window.localStorage.setItem('bg_saved_addresses', JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const handlePromoteAddressToDefault = (addr: SavedCustomerAddress) => {
    const extractedArea =
      addr.area?.trim() ||
      extractLocalityArea(addr.recipientArea, addr.streetAddress);
    const dirDefaults = resolveDirectoryDefaultsForGeo({
      districtId: addr.districtId,
      upazilaId: addr.upazilaId,
      existingPostCode: addr.postCode,
      existingArea: extractedArea,
      existingPostOffice: addr.postOffice,
    });
    setProfDivisionId(
      addr.divisionId ??
        getDivisionForDistrict(addr.districtId)?.id ??
        dirDefaults.divisionId
    );
    setProfDistrictId(addr.districtId);
    setProfUpazilaId(addr.upazilaId);
    setProfLocalityArea(extractedArea || dirDefaults.area);
    setProfPostOffice(addr.postOffice || dirDefaults.postOffice);
    setProfPostCode(addr.postCode || dirDefaults.postCode);
    setProfStreet(addr.streetAddress);
    setProfLandmark(addr.landmark);
    setProfileFeedback({
      type: 'success',
      text:
        locale === 'bn'
          ? 'ঠিকানাটি ডিফল্ট ফর্মে লোড হয়েছে — সংরক্ষণ করতে "ঠিকানা আপডেট করুন" চাপুন।'
          : 'Loaded into Default Delivery Address — click "Update Address" to save.',
    });
  };

  const handleRemoveAddress = (id: string) => {
    const next = savedAddresses.filter((a) => a.id !== id);
    setSavedAddresses(next);
    try {
      window.localStorage.setItem('bg_saved_addresses', JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const formatPaddedStat = (count: number) => {
    const padded = String(count).padStart(2, '0');
    return locale === 'bn'
      ? formatLocaleNumber(count, 'bn').padStart(2, '০')
      : padded;
  };

  const displayPhone = isAuthenticated ? deliveryProfile?.customerPhone || profPhone || '' : '';
  const displayEmail = isAuthenticated ? deliveryProfile?.customerEmail || profEmail || '' : '';
  const displayName = isAuthenticated ? deliveryProfile?.customerName || profName || '' : '';

  const editorialFieldLabel =
    'block text-[11px] uppercase font-semibold tracking-[0.06em] text-ink/80';
  const editorialInputClass =
    'w-full min-h-[44px] rounded-lg border border-border bg-bg px-3.5 py-2 text-sm text-ink placeholder:text-ink/40 focus:border-accent focus:bg-white focus:outline-none transition-colors';
  const editorialSelectClass =
    'w-full min-h-[44px] rounded-lg border border-border bg-bg px-3.5 py-2 text-sm text-ink focus:border-accent focus:bg-white focus:outline-none transition-colors cursor-pointer';
  const primaryEditorialBtn =
    'inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-accent text-white font-mono text-xs uppercase tracking-[0.12em] hover:opacity-90 disabled:opacity-50 disabled:pointer-events-none transition-colors cursor-pointer';
  const outlineEditorialBtn =
    'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-transparent border border-accent/35 text-ink font-mono text-xs uppercase tracking-[0.12em] hover:border-accent hover:bg-accent hover:text-white disabled:opacity-50 disabled:pointer-events-none transition-colors cursor-pointer';
  const sectionIconChip =
    'w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-full border border-border bg-surface text-accent flex items-center justify-center';

  return (
    <StorefrontShell siteSettings={siteSettings} categories={categories} hideInstallPrompt={accountPromptOpen}>
      <Dialog open={accountPromptOpen} onOpenChange={setAccountPromptOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl bg-[#fffdf8] p-6 sm:p-8">
          <DialogTitle className="pr-8 text-xl text-[#173524]">{locale === 'bn' ? 'আপনার অ্যাকাউন্ট তৈরি করুন' : 'Create your account'}</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-[#506357]">{locale === 'bn' ? 'অর্ডার স্ট্যাটাস, হিস্ট্রি এবং প্রোফাইল ও ঠিকানা দেখতে অ্যাকাউন্ট তৈরি করুন বা লগইন করুন। গেস্ট হিসেবে করা অর্ডার স্বয়ংক্রিয়ভাবে অ্যাকাউন্টে যুক্ত হয় না। আপনার উইশলিস্ট গেস্ট হিসেবেও দেখতে পারবেন।' : 'Create an account or sign in to view order status, history, profile and addresses. Guest orders are not linked automatically. Your wishlist is available without signing in.'}</DialogDescription>
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" className="min-h-[44px] rounded-xl bg-[#245c39] px-4 text-sm font-semibold text-white" onClick={() => { setRegistering(true); setAuthError(null); setAccountPromptOpen(false); setShowAuthForm(true); setActiveTab('orders'); }}>{locale === 'bn' ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create account'}</button>
            <button type="button" className="min-h-[44px] rounded-xl border border-[#a8c4ae] px-4 text-sm font-semibold text-[#245c39]" onClick={() => { setRegistering(false); setAuthError(null); setAccountPromptOpen(false); setShowAuthForm(true); setActiveTab('orders'); }}>{locale === 'bn' ? 'লগইন করুন' : 'Sign in'}</button>
          </div>
        </DialogContent>
      </Dialog>
      <div className="account-page max-w-[1440px] min-w-0 mx-auto px-3.5 sm:px-8 lg:px-10 py-6 sm:py-12 pb-10 md:pb-20">
        <div className="account-intro mb-6 sm:mb-10">
          <span className="account-eyebrow">{locale === 'bn' ? 'আপনার ব্যক্তিগত স্থান' : 'YOUR PERSONAL SPACE'}</span>
          <h2 className="font-display text-[2.4rem] sm:text-[3.75rem] font-semibold tracking-tight leading-[1.1] text-ink mt-2">
            {locale === 'bn' ? 'আমার অ্যাকাউন্ট' : 'Your account'}
          </h2>
          <p className="mt-3 text-sm sm:text-base text-muted max-w-xl">
            {locale === 'bn' ? 'আপনার অর্ডার, পছন্দের পণ্য ও ব্যক্তিগত তথ্য—সব এক জায়গায়।' : 'Your orders, saved pieces and personal details, all in one place.'}
          </p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-5 sm:gap-8 lg:gap-10 items-start">
          {/* 1. Left Sidebar Profile Card */}
          <aside className="account-sidebar lg:sticky lg:top-28 min-w-0">
            <div className="account-profile-card bg-surface p-4 sm:p-7 rounded-xl border border-border">
              <div
                aria-hidden="true"
                className="w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-accent text-white flex items-center justify-center font-display text-2xl sm:text-3xl font-semibold leading-none mb-3 sm:mb-4 select-none"
              >
                <UserRound className="h-7 w-7 sm:h-9 sm:w-9" strokeWidth={1.7} />
              </div>

              <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-ink/60 mb-1">
                {locale === 'bn' ? 'গ্রাহক প্রোফাইল' : 'Customer Profile'}
              </span>

              <h1 className="font-display text-xl sm:text-[1.85rem] font-semibold leading-tight text-ink mb-2 break-words">
                {displayName || (locale === 'bn' ? 'আমার অ্যাকাউন্ট' : 'My Account')}
              </h1>

              {/* Clean Status & Logout Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 sm:pb-4 border-b border-border text-xs">
                <span
                  className={`font-mono text-[11px] uppercase tracking-[0.06em] inline-flex items-center gap-1.5 ${
                    isAuthenticated ? 'text-success' : 'text-ink/60'
                  }`}
                >
                  {isAuthenticated && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  {isAuthenticated
                    ? locale === 'bn'
                      ? 'লগইন করা আছে'
                      : 'Signed in'
                    : locale === 'bn'
                    ? 'গেস্ট অ্যাকাউন্ট'
                    : 'Guest Account'}
                </span>

                {isAuthenticated && (
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={authLoading}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--store-terracotta)]/45 px-3 font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--store-terracotta)] transition-colors hover:border-[var(--store-terracotta)] hover:bg-[var(--store-terracotta)] hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    {locale === 'bn' ? 'লগ আউট' : 'Log out'}
                  </button>
                )}
              </div>

              {/* Clean Contact Summary (ID, Mobile, Email — no repeated address clutter) */}
              <div className="mt-4 space-y-2.5 text-xs text-ink/85">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink/55 shrink-0">
                    {locale === 'bn' ? 'আইডি' : 'ID'}
                  </span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] text-ink truncate">
                      {verifiedPhone ?? '—'}
                    </span>
                    {verifiedPhone && (
                      <button
                        type="button"
                        onClick={handleCopyUserId}
                        aria-label={
                          locale === 'bn'
                            ? 'অ্যাকাউন্ট পরিচয় কপি করুন'
                            : 'Copy account identifier'
                        }
                        className="p-1 rounded-md text-ink/60 hover:text-ink hover:bg-white cursor-pointer inline-flex items-center shrink-0"
                      >
                        {isCopiedId ? (
                          <Check className="w-3.5 h-3.5 text-success" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {displayPhone && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-ink/60 shrink-0">
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{locale === 'bn' ? 'মোবাইল' : 'Mobile'}</span>
                    </span>
                    <span className="font-mono text-[11px] text-ink tabular-nums truncate">
                      {displayPhone}
                    </span>
                  </div>
                )}

                {displayEmail && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-ink/60 shrink-0">
                      <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{locale === 'bn' ? 'ইমেইল' : 'Email'}</span>
                    </span>
                    <span className="text-[11px] text-ink truncate">
                      {displayEmail}
                    </span>
                  </div>
                )}

                {verifiedPhone && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="inline-flex items-center gap-1.5 text-ink/60 shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{locale === 'bn' ? 'পাসওয়ার্ড ও 2FA সেটিংস' : 'Password & 2FA Settings'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('addresses');
                        window.setTimeout(() => {
                          document.getElementById('customer-2fa-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 60);
                      }}
                      className={`text-[11px] font-semibold underline-offset-2 hover:underline cursor-pointer ${
                        totpEnabled ? 'text-success' : 'text-[var(--store-terracotta)]'
                      }`}
                    >
                      {totpEnabled
                        ? locale === 'bn' ? 'সক্রিয় · পরিচালনা' : 'Active · Manage'
                        : locale === 'bn' ? 'সেটআপ করুন' : 'Set up 2FA'}
                    </button>
                  </div>
                )}
              </div>

              {/* 3-Column Stats Grid */}
              <div className="account-stats grid grid-cols-3 gap-2 sm:gap-2.5 mt-4 sm:mt-6 pt-4 sm:pt-5 border-t border-border">
                <div className="text-center p-2 rounded-lg bg-bg border border-border/70">
                  <span className="block font-display text-xl sm:text-2xl font-semibold text-ink tabular-nums leading-none">
                    {verifiedPhone ? formatPaddedStat(customerOrders.length) : '—'}
                  </span>
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-ink/55 mt-1.5">
                    {locale === 'bn' ? 'অর্ডার' : 'Orders'}
                  </span>
                </div>

                <div className="text-center p-2 rounded-lg bg-bg border border-border/70">
                  <span className="block font-display text-xl sm:text-2xl font-semibold text-ink tabular-nums leading-none">
                    {formatPaddedStat(wishlistedProducts.length)}
                  </span>
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-ink/55 mt-1.5">
                    {locale === 'bn' ? 'উইশলিস্ট' : 'Wishlist'}
                  </span>
                </div>

                <div className="text-center p-2 rounded-lg bg-bg border border-border/70">
                  <span className="block font-display text-xl sm:text-2xl font-semibold text-ink tabular-nums leading-none">
                    {isAuthenticated ? formatPaddedStat(savedAddresses.length + (deliveryProfile?.streetAddress ? 1 : 0)) : '—'}
                  </span>
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-ink/55 mt-1.5">
                    {locale === 'bn' ? 'ঠিকানা' : 'Address'}
                  </span>
                </div>
              </div>
            </div>
          </aside>

          {/* 2. Right Content Shell */}
          <div className="account-content flex flex-col gap-5 sm:gap-7 min-w-0">
            {/* Editorial Underline Tab Navigation */}
            <nav
              aria-label={locale === 'bn' ? 'অ্যাকাউন্ট মেনু' : 'Account navigation'}
              className="account-nav flex gap-2 overflow-x-auto scrollbar-none -mx-3.5 px-3.5 sm:mx-0 sm:px-0"
            >
              <button
                type="button"
                onClick={() => selectAccountTab('tracking')}
                aria-current={activeTab === 'tracking' ? 'page' : undefined}
                className={`min-h-[44px] inline-flex items-center shrink-0 py-2.5 bg-transparent border-0 font-mono text-xs uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer relative transition-opacity ${
                  activeTab === 'tracking'
                    ? 'opacity-100 text-ink after:content-[""] after:absolute after:bottom-0 after:left-0 after:w-full after:h-[2px] after:bg-accent'
                    : 'opacity-50 hover:opacity-85 text-ink'
                }`}
              >
                {locale === 'bn' ? 'অর্ডার স্ট্যাটাস' : 'Order Status'}
              </button>

              <button
                type="button"
                onClick={() => selectAccountTab('orders')}
                aria-current={isAuthenticated && activeTab === 'orders' ? 'page' : undefined}
                className={`min-h-[44px] inline-flex items-center shrink-0 py-2.5 bg-transparent border-0 font-mono text-xs uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer relative transition-opacity ${
                  activeTab === 'orders'
                    ? 'opacity-100 text-ink after:content-[""] after:absolute after:bottom-0 after:left-0 after:w-full after:h-[2px] after:bg-accent'
                    : 'opacity-50 hover:opacity-85 text-ink'
                }`}
              >
                {locale === 'bn'
                  ? `হিস্ট্রি (${formatLocaleNumber(customerOrders.length, locale)})`
                  : `History (${customerOrders.length})`}
              </button>

              <button
                type="button"
                onClick={() => selectAccountTab('addresses')}
                aria-current={activeTab === 'addresses' ? 'page' : undefined}
                className={`min-h-[44px] inline-flex items-center shrink-0 py-2.5 bg-transparent border-0 font-mono text-xs uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer relative transition-opacity ${
                  activeTab === 'addresses'
                    ? 'opacity-100 text-ink after:content-[""] after:absolute after:bottom-0 after:left-0 after:w-full after:h-[2px] after:bg-accent'
                    : 'opacity-50 hover:opacity-85 text-ink'
                }`}
              >
                {locale === 'bn' ? 'প্রোফাইল ও ঠিকানা' : 'Profile & Addresses'}
              </button>

              <button
                type="button"
                onClick={() => selectAccountTab('wishlist')}
                aria-current={activeTab === 'wishlist' ? 'page' : undefined}
                className={`min-h-[44px] inline-flex items-center shrink-0 py-2.5 bg-transparent border-0 font-mono text-xs uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer relative transition-opacity ${
                  activeTab === 'wishlist'
                    ? 'opacity-100 text-ink after:content-[""] after:absolute after:bottom-0 after:left-0 after:w-full after:h-[2px] after:bg-accent'
                    : 'opacity-50 hover:opacity-85 text-ink'
                }`}
              >
                {wishlistedProducts.length > 0
                  ? `${dict.common.wishlist} (${formatLocaleNumber(wishlistedProducts.length, locale)})`
                  : dict.common.wishlist}
              </button>
            </nav>

            {/* 3. Tab Panel 1: Order Lookup */}
            {isAuthenticated && activeTab === 'tracking' && (
              <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-5 sm:space-y-6">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="font-display text-2xl sm:text-[1.75rem] font-semibold text-ink">
                    {locale === 'bn' ? 'অর্ডারের অবস্থা দেখুন' : 'Check Order Status'}
                  </h2>
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink/55">
                    {locale === 'bn' ? 'নিরাপদ ট্র্যাকিং' : 'Secure Lookup'}
                  </span>
                </div>

                <p className="text-sm text-ink/70 max-w-2xl">
                  {locale === 'bn'
                    ? 'নিরাপদ ট্র্যাকিং টোকেন দিন, অথবা নিজের অর্ডার নম্বর দেখতে অ্যাকাউন্টে লগইন করুন। এখানে কুরিয়ারের লাইভ আপডেট দেখানো হয় না।'
                    : 'Enter a secure tracking token, or sign in to view your own order number. Live courier updates are not connected.'}
                </p>

                <form
                  onSubmit={handleTrackOrder}
                  className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-end pt-1"
                >
                  <div className="space-y-1.5">
                    <label htmlFor="order-lookup-input" className={editorialFieldLabel}>
                      {locale === 'bn'
                        ? 'ট্র্যাকিং টোকেন বা অর্ডার নম্বর'
                        : 'Tracking Token or Order Number'}
                    </label>
                    <input
                      id="order-lookup-input"
                      type="text"
                      value={orderLookupNo}
                      onChange={(e) => setOrderLookupNo(e.target.value)}
                      placeholder={
                        locale === 'bn'
                          ? 'trk_... অথবা নিজের অর্ডার নম্বর'
                          : 'trk_... or your order number'
                      }
                      aria-label={
                        locale === 'bn'
                          ? 'ট্র্যাকিং টোকেন বা অর্ডার নম্বর'
                          : 'Tracking token or order number'
                      }
                      className={`${editorialInputClass} font-mono`}
                    />
                  </div>
                  <button type="submit" className={primaryEditorialBtn}>
                    <span>{locale === 'bn' ? 'ট্র্যাক করুন' : 'Track Order'}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </form>

                {recentOrders.length > 0 && (
                  <div className="pt-5 border-t border-border flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink/55">
                      {locale === 'bn' ? 'সাম্প্রতিক অর্ডার:' : 'Recent Orders:'}
                    </span>
                    {recentOrders.map((ordNo) => (
                      <Link
                        key={ordNo}
                        href={`/order-tracking/${encodeURIComponent(ordNo)}`}
                        className="px-3 py-1.5 rounded-lg font-mono text-xs border border-border bg-surface text-ink hover:border-accent transition-colors"
                      >
                        {ordNo}
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* 4. Tab Panel 2: Account Order History & Auth */}
            {(isAuthenticated || showAuthForm) && activeTab === 'orders' && (
              <div className="space-y-5 sm:space-y-6">
                <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-5 sm:space-y-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h2 className="font-display text-2xl sm:text-[1.75rem] font-semibold text-ink">
                      {verifiedPhone
                        ? locale === 'bn'
                          ? 'অর্ডার হিস্ট্রি'
                          : 'Order History'
                        : locale === 'bn'
                        ? 'গ্রাহক অ্যাকাউন্ট লগইন'
                        : 'Customer Account'}
                    </h2>
                    {verifiedPhone && (
                      <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink/60">
                        {locale === 'bn'
                          ? `${formatLocaleNumber(customerOrders.length, locale)}টি অর্ডার`
                          : `${customerOrders.length} Orders`}
                      </span>
                    )}
                  </div>

                  {sessionLoading ? (
                    <p role="status" className="text-sm text-ink/65 font-mono">
                      {locale === 'bn' ? 'অ্যাকাউন্ট যাচাই হচ্ছে…' : 'Checking your account…'}
                    </p>
                  ) : !verifiedPhone ? (
                    <div className="space-y-5">
                      <p className="text-sm text-ink/70 max-w-2xl">
                        {locale === 'bn'
                          ? 'ফোন নম্বর বা ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন। অতিথি হিসেবে করা অর্ডার স্বয়ংক্রিয়ভাবে যুক্ত হয় না।'
                          : 'Sign in with your phone number or email and password. Guest orders are not linked automatically.'}
                      </p>

                      {/* Segmented mode switcher: Sign In / Create Account */}
                      <div
                        role="tablist"
                        aria-label={
                          locale === 'bn'
                            ? 'লগইন বা নতুন অ্যাকাউন্ট তৈরি'
                            : 'Sign in or create an account'
                        }
                        className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-surface border border-border max-w-md"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={!registering}
                          onClick={() => {
                            setRegistering(false);
                            setMfaChallengeToken(null);
                            setMfaCode('');
                            setAuthError(null);
                          }}
                          className={`min-h-[44px] rounded-md font-mono text-xs uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                            !registering
                              ? 'bg-accent text-white'
                              : 'text-ink/70 hover:text-ink'
                          }`}
                        >
                          {locale === 'bn' ? 'লগইন' : 'Sign In'}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={registering}
                          onClick={() => {
                            setRegistering(true);
                            setMfaChallengeToken(null);
                            setMfaCode('');
                            setAuthError(null);
                          }}
                          className={`min-h-[44px] rounded-md font-mono text-xs uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                            registering
                              ? 'bg-accent text-white'
                              : 'text-ink/70 hover:text-ink'
                          }`}
                        >
                          {locale === 'bn' ? 'নতুন অ্যাকাউন্ট' : 'Create Account'}
                        </button>
                      </div>

                      <form onSubmit={handlePasswordAuth} className="space-y-4 max-w-md">
                        {mfaChallengeToken ? (
                          <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
                            <p className="text-xs font-semibold text-ink">
                              {locale === 'bn'
                                ? 'ধাপ ২: Two-Factor Authentication (2FA) যাচাই'
                                : 'Step 2: Two-Factor Authentication (2FA)'}
                            </p>
                            <div className="space-y-1.5">
                              <label htmlFor="account-mfa-code" className={editorialFieldLabel}>
                                {locale === 'bn'
                                  ? '৬-ডিজিট TOTP অথবা ৮-অক্ষরের ব্যাকআপ কোড'
                                  : '6-digit TOTP or 8-char backup code'}
                              </label>
                              <input
                                id="account-mfa-code"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={16}
                                value={mfaCode}
                                onChange={(e) => setMfaCode(e.target.value)}
                                placeholder="123456"
                                required
                                className={`${editorialInputClass} font-mono tracking-widest`}
                              />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="submit"
                                disabled={authLoading}
                                className={`${primaryEditorialBtn} flex-1`}
                              >
                                {authLoading
                                  ? locale === 'bn' ? 'যাচাই হচ্ছে…' : 'Verifying…'
                                  : locale === 'bn' ? 'যাচাই করে লগইন করুন' : 'Verify & Sign In'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMfaChallengeToken(null);
                                  setMfaCode('');
                                  setAuthNotice(null);
                                  setAuthError(null);
                                }}
                                className={outlineEditorialBtn}
                              >
                                {locale === 'bn' ? 'পিছনে যান' : 'Back'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="space-y-1.5">
                              <label htmlFor="account-login-identifier" className={editorialFieldLabel}>
                                {registering
                                  ? locale === 'bn' ? 'ইমেইল ঠিকানা *' : 'Email address *'
                                  : locale === 'bn' ? 'ফোন নম্বর অথবা ইমেইল' : 'Phone Number or Email'}
                              </label>
                              <input
                                id="account-login-identifier"
                                type={registering ? 'email' : 'text'}
                                value={loginPhone}
                                onChange={(e) => setLoginPhone(e.target.value)}
                                autoComplete="username"
                                required
                                className={editorialInputClass}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="account-login-password" className={editorialFieldLabel}>
                                {locale === 'bn' ? 'পাসওয়ার্ড' : 'Password'}
                              </label>
                              <div className="relative">
                                <input
                                  id="account-login-password"
                                  type={showPassword ? 'text' : 'password'}
                                  value={password}
                                  onChange={(e) => setPassword(e.target.value)}
                                  minLength={registering ? 10 : 1}
                                  maxLength={128}
                                  autoComplete={registering ? 'new-password' : 'current-password'}
                                  required
                                  className={`${editorialInputClass} pr-12`}
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPassword((prev) => !prev)}
                                  aria-label={
                                    showPassword
                                      ? locale === 'bn'
                                        ? 'পাসওয়ার্ড লুকান'
                                        : 'Hide password'
                                      : locale === 'bn'
                                      ? 'পাসওয়ার্ড দেখান'
                                      : 'Show password'
                                  }
                                  aria-pressed={showPassword}
                                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-ink/60 hover:text-ink hover:bg-surface cursor-pointer"
                                >
                                  {showPassword ? (
                                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                                  ) : (
                                    <Eye className="w-4 h-4" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                              {registering && (
                                <p className="text-xs text-ink/65">
                                  {locale === 'bn'
                                    ? 'পাসওয়ার্ড অন্তত ১০ অক্ষরের হতে হবে।'
                                    : 'Use at least 10 characters for your password.'}
                                </p>
                              )}

                              {registering ? (
                                <div className="space-y-1.5">
                                  <label htmlFor="account-register-phone" className={editorialFieldLabel}>
                                    {locale === 'bn' ? 'মোবাইল নম্বর (ঐচ্ছিক)' : 'Phone number (optional)'}
                                  </label>
                                  <input
                                    id="account-register-phone"
                                    type="tel"
                                    value={registerPhone}
                                    onChange={(e) => setRegisterPhone(e.target.value)}
                                    autoComplete="tel"
                                    placeholder="01711002233"
                                    className={editorialInputClass}
                                  />
                                </div>
                              ) : null}
                            </div>

                            <button
                              type="submit"
                              disabled={authLoading}
                              className={`${primaryEditorialBtn} w-full sm:w-auto`}
                            >
                              {authLoading
                                ? locale === 'bn'
                                  ? 'যাচাই হচ্ছে…'
                                  : 'Signing in…'
                                : registering
                                ? locale === 'bn'
                                  ? 'অ্যাকাউন্ট তৈরি করুন'
                                  : 'Create Account'
                                : locale === 'bn'
                                ? 'লগইন'
                                : 'Sign In'}
                            </button>
                          </>
                        )}
                      </form>
                      {!mfaChallengeToken && !registering && (
                        <div className="mt-3">
                          <ForgotPasswordForm scope="customer" locale={locale === 'bn' ? 'bn' : 'en'} />
                        </div>
                      )}
                    </div>
                  ) : null}

                  {authNotice && (
                    <p role="status" className="text-xs font-medium text-success p-3.5 rounded-lg border border-success/30 bg-surface">
                      {authNotice}
                    </p>
                  )}

                  {authError && (
                    <div
                      role="alert"
                      className="text-xs font-medium text-danger p-3.5 rounded-lg border border-danger/30 bg-surface space-y-1.5"
                    >
                      <p>{authError}</p>
                      {!verifiedPhone && (
                        <button
                          type="button"
                          className="font-mono uppercase tracking-[0.08em] underline cursor-pointer"
                          onClick={() => {
                            setAuthError(null);
                            setSessionRetry((n) => n + 1);
                          }}
                        >
                          {locale === 'bn' ? 'আবার চেষ্টা করুন' : 'Try again'}
                        </button>
                      )}
                    </div>
                  )}

                  {verifiedPhone && (() => {
                    const activeStatuses = new Set<OrderStatus>([
                      'pending_confirmation',
                      'confirmed',
                      'packed',
                      'shipped',
                      'out_for_delivery',
                    ]);
                    const closedStatuses = new Set<OrderStatus>([
                      'cancelled',
                      'return_initiated',
                      'returned',
                    ]);
                    const activeOrdersCount = customerOrders.filter((o) => activeStatuses.has(o.status)).length;
                    const deliveredOrdersCount = customerOrders.filter((o) => o.status === 'delivered').length;
                    const closedOrdersCount = customerOrders.filter((o) => closedStatuses.has(o.status)).length;
                    const totalSpentPoisha = customerOrders
                      .filter((o) => !closedStatuses.has(o.status))
                      .reduce((sum, o) => sum + o.totalPayablePoisha, 0);

                    const queryLower = orderSearchQuery.trim().toLowerCase();
                    const visibleOrders = customerOrders.filter((ord) => {
                      if (orderFilter === 'active' && !activeStatuses.has(ord.status)) return false;
                      if (orderFilter === 'delivered' && ord.status !== 'delivered') return false;
                      if (orderFilter === 'closed' && !closedStatuses.has(ord.status)) return false;
                      if (!queryLower) return true;
                      return (
                        ord.orderNo.toLowerCase().includes(queryLower) ||
                        (ord.trackingCode ?? '').toLowerCase().includes(queryLower) ||
                        ord.items.some(
                          (item) =>
                            item.productNameBn.toLowerCase().includes(queryLower) ||
                            (item.productNameEn ?? '').toLowerCase().includes(queryLower) ||
                            item.publicSku.toLowerCase().includes(queryLower),
                        )
                      );
                    });

                    const catalogBySku = new Map<string, { slug: string; imageUrl: string | null }>();
                    for (const prod of products) {
                      for (const variant of prod.variants) {
                        catalogBySku.set(variant.publicSku, {
                          slug: prod.slug,
                          imageUrl: variant.imageUrl ?? prod.images[0] ?? null,
                        });
                      }
                    }

                    return (
                      <div className="space-y-5">
                        {customerOrders.length === 0 ? (
                          <div className="p-8 rounded-xl border border-border bg-surface/60 text-center space-y-3">
                            <Package className="w-8 h-8 text-muted mx-auto" aria-hidden="true" />
                            <p className="text-sm font-medium text-ink">
                              {locale === 'bn'
                                ? 'আপনার অ্যাকাউন্টে এখনও কোনো অর্ডার পাওয়া যায়নি।'
                                : 'No orders found in this account yet.'}
                            </p>
                            <Link
                              href="/shop"
                              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-accent px-5 text-xs font-mono uppercase tracking-[0.1em] text-white hover:opacity-90"
                            >
                              <span>{dict.common.continueShopping}</span>
                              <ArrowRight className="w-4 h-4" aria-hidden="true" />
                            </Link>
                          </div>
                        ) : (
                          <>
                            {/* Order History Summary Strip */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                              <div className="rounded-xl border border-border bg-surface/60 px-4 py-3.5">
                                <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                                  {locale === 'bn' ? 'মোট অর্ডার' : 'Total Orders'}
                                </span>
                                <span className="mt-1 block font-display text-2xl font-bold text-ink tabular-nums">
                                  {formatPaddedStat(customerOrders.length)}
                                </span>
                              </div>
                              <div className="rounded-xl border border-border bg-surface/60 px-4 py-3.5">
                                <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                                  {locale === 'bn' ? 'চলমান' : 'In Progress'}
                                </span>
                                <span className="mt-1 block font-display text-2xl font-bold text-[var(--store-terracotta)] tabular-nums">
                                  {formatPaddedStat(activeOrdersCount)}
                                </span>
                              </div>
                              <div className="rounded-xl border border-border bg-surface/60 px-4 py-3.5">
                                <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                                  {locale === 'bn' ? 'ডেলিভারি সম্পন্ন' : 'Delivered'}
                                </span>
                                <span className="mt-1 block font-display text-2xl font-bold text-[#15803D] tabular-nums">
                                  {formatPaddedStat(deliveredOrdersCount)}
                                </span>
                              </div>
                              <div className="rounded-xl border border-border bg-surface/60 px-4 py-3.5">
                                <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                                  {locale === 'bn' ? 'মোট খরচ' : 'Total Spent'}
                                </span>
                                <span className="mt-1 block font-display text-xl sm:text-2xl font-bold text-ink tabular-nums">
                                  {formatPoishaToBdt(totalSpentPoisha, locale)}
                                </span>
                              </div>
                            </div>

                            {/* Filter Tabs & Quick Search */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
                              <div
                                role="tablist"
                                aria-label={locale === 'bn' ? 'অর্ডার ফিল্টার' : 'Order filters'}
                                className="flex items-center gap-1.5 overflow-x-auto scrollbar-none border-b border-border sm:border-b-0 pb-1 sm:pb-0"
                              >
                                {[
                                  {
                                    key: 'all' as const,
                                    labelBn: 'সব',
                                    labelEn: 'All',
                                    count: customerOrders.length,
                                  },
                                  {
                                    key: 'active' as const,
                                    labelBn: 'চলমান',
                                    labelEn: 'Active',
                                    count: activeOrdersCount,
                                  },
                                  {
                                    key: 'delivered' as const,
                                    labelBn: 'সম্পন্ন',
                                    labelEn: 'Delivered',
                                    count: deliveredOrdersCount,
                                  },
                                  {
                                    key: 'closed' as const,
                                    labelBn: 'বাতিল / রিটার্ন',
                                    labelEn: 'Closed',
                                    count: closedOrdersCount,
                                  },
                                ].map((f) => {
                                  const selected = orderFilter === f.key;
                                  return (
                                    <button
                                      key={f.key}
                                      type="button"
                                      role="tab"
                                      aria-selected={selected}
                                      onClick={() => setOrderFilter(f.key)}
                                      className={`inline-flex min-h-[44px] items-center gap-1.5 px-3.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                                        selected
                                          ? 'border-accent bg-accent text-white'
                                          : 'border-border bg-white text-ink/80 hover:border-accent/50 hover:text-ink'
                                      }`}
                                    >
                                      <span>{locale === 'bn' ? f.labelBn : f.labelEn}</span>
                                      <span
                                        className={`font-mono text-[11px] tabular-nums ${
                                          selected ? 'text-white/85' : 'text-muted'
                                        }`}
                                      >
                                        ({formatLocaleNumber(f.count, locale)})
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="relative min-w-0 sm:w-64">
                                <Search
                                  className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                                  aria-hidden="true"
                                />
                                <input
                                  type="search"
                                  value={orderSearchQuery}
                                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                                  placeholder={
                                    locale === 'bn'
                                      ? 'অর্ডার নম্বর বা পণ্য খুঁজুন…'
                                      : 'Search order ID or item…'
                                  }
                                  aria-label={
                                    locale === 'bn'
                                      ? 'অর্ডার হিস্টোরি অনুসন্ধান'
                                      : 'Search order history'
                                  }
                                  className="w-full min-h-[44px] rounded-lg border border-border bg-white pl-9 pr-3 text-base sm:text-xs text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
                                />
                              </div>
                            </div>

                            {reorderNotice && (
                              <p
                                role="status"
                                className="text-xs font-medium text-[#B45309] p-3.5 rounded-lg border border-[#B45309]/30 bg-surface"
                              >
                                {reorderNotice}
                              </p>
                            )}

                            {visibleOrders.length === 0 ? (
                              <div className="p-8 rounded-xl border border-border bg-surface/50 text-center space-y-2">
                                <p className="text-sm text-ink/75">
                                  {locale === 'bn'
                                    ? 'এই ফিল্টারের সাথে মেলে এমন কোনো অর্ডার নেই।'
                                    : 'No orders match this filter or search.'}
                                </p>
                              </div>
                            ) : (
                              <div className="space-y-4">
                                {visibleOrders.map((ord) => {
                                  const statusMeta = getAccountOrderStatusMeta(ord.status, locale);
                                  const StatusIcon = statusMeta.Icon;
                                  const isDownloading = downloadingInvoiceOrderNo === ord.orderNo;
                                  const cardInvoiceError =
                                    invoiceError?.orderNo === ord.orderNo ? invoiceError.message : null;
                                  const paymentLabel =
                                    ord.paymentMethod === 'bkash_manual'
                                      ? locale === 'bn'
                                        ? 'বিকাশ পেমেন্ট'
                                        : 'bKash Payment'
                                      : locale === 'bn'
                                        ? 'ক্যাশ অন ডেলিভারি'
                                        : 'Cash on Delivery';

                                  return (
                                    <article
                                      key={ord.orderNo}
                                      className="rounded-xl border border-border bg-white overflow-hidden shadow-[0_4px_16px_rgba(27,67,50,0.03)]"
                                    >
                                      {/* Card Header */}
                                      <div className="px-4 sm:px-6 py-4 bg-surface/70 border-b border-border flex flex-wrap items-start justify-between gap-3">
                                        <div className="space-y-1 min-w-0">
                                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                            <Link
                                              href={`/order-tracking/${encodeURIComponent(
                                                ord.secureTrackingToken || ord.orderNo
                                              )}`}
                                              className="font-mono text-sm sm:text-base font-bold text-ink hover:text-accent hover:underline underline-offset-4 break-all"
                                            >
                                              {ord.orderNo}
                                            </Link>
                                            <span className="text-ink/25" aria-hidden="true">·</span>
                                            <span
                                              className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold ${statusMeta.toneClass}`}
                                            >
                                              <StatusIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                                              <span>{statusMeta.label}</span>
                                            </span>
                                          </div>
                                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                                            <span>{formatLocaleDateTime(ord.createdAt, locale)}</span>
                                            <span className="text-ink/25" aria-hidden="true">·</span>
                                            <span>{paymentLabel}</span>
                                            {ord.trackingCode && (
                                              <>
                                                <span className="text-ink/25" aria-hidden="true">·</span>
                                                <span className="font-mono text-ink/80">
                                                  {locale === 'bn' ? 'ট্র্যাকিং:' : 'Tracking:'} {ord.trackingCode}
                                                </span>
                                              </>
                                            )}
                                          </div>
                                        </div>

                                        <div className="text-left sm:text-right shrink-0">
                                          <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                                            {locale === 'bn' ? 'মোট বিল' : 'Order Total'}
                                          </span>
                                          <span className="font-display text-xl sm:text-2xl font-bold text-ink tabular-nums">
                                            {formatPoishaToBdt(ord.totalPayablePoisha, locale)}
                                          </span>
                                        </div>
                                      </div>

                                      {/* Itemized Lines */}
                                      <div className="divide-y divide-border/60 px-4 sm:px-6">
                                        {ord.items.map((item, idx) => {
                                          const catalogHit = catalogBySku.get(item.publicSku);
                                          const itemName = localizedField(item, 'productNameBn', locale);
                                          const variantName = localizedField(item, 'variantTitleBn', locale);

                                          return (
                                            <div
                                              key={`${ord.orderNo}-${item.publicSku}-${idx}`}
                                              className="py-3.5 flex items-center justify-between gap-3"
                                            >
                                              <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-11 h-11 shrink-0 rounded-lg border border-border bg-surface overflow-hidden flex items-center justify-center">
                                                  {catalogHit?.imageUrl ? (
                                                    <img
                                                      src={productImageUrl(catalogHit.imageUrl)}
                                                      onError={productImageFallback}
                                                      alt={itemName}
                                                      referrerPolicy="no-referrer"
                                                      loading="lazy"
                                                      className="w-full h-full object-cover"
                                                    />
                                                  ) : (
                                                    <Package className="w-4 h-4 text-muted" aria-hidden="true" />
                                                  )}
                                                </div>

                                                <div className="min-w-0 space-y-0.5">
                                                  {catalogHit?.slug ? (
                                                    <Link
                                                      href={`/product/${encodeURIComponent(catalogHit.slug)}`}
                                                      className="block text-sm font-semibold text-ink hover:text-accent hover:underline truncate"
                                                    >
                                                      {itemName}
                                                    </Link>
                                                  ) : (
                                                    <p className="text-sm font-semibold text-ink truncate">
                                                      {itemName}
                                                    </p>
                                                  )}
                                                  <p className="text-xs text-muted truncate">
                                                    {variantName} ·{' '}
                                                    <span className="tabular-nums">
                                                      {formatLocaleNumber(item.quantity, locale)} ×{' '}
                                                      {formatPoishaToBdt(item.unitSalePricePoisha, locale)}
                                                    </span>
                                                  </p>
                                                </div>
                                              </div>

                                              <span className="font-display text-base font-semibold text-ink tabular-nums shrink-0">
                                                {formatPoishaToBdt(item.lineSubtotalPoisha, locale)}
                                              </span>
                                            </div>
                                          );
                                        })}
                                      </div>

                                      {/* Customer-owned transaction receipts: never exposed on public tracking or courier data. */}
                                      <section className="border-t border-border/70 px-4 py-4 sm:px-6" aria-label={locale === 'bn' ? 'লেনদেনের ইতিহাস' : 'Transaction history'}>
                                        <div className="mb-2 flex items-center justify-between gap-3">
                                          <h3 className="text-xs font-bold text-ink">{locale === 'bn' ? 'লেনদেনের ইতিহাস' : 'Transaction history'}</h3>
                                          <span className="text-[10px] font-medium text-muted">{locale === 'bn' ? 'আপনার অ্যাকাউন্টে সীমাবদ্ধ' : 'Private to your account'}</span>
                                        </div>
                                        {ord.paymentTransactions?.length ? (
                                          <ul className="divide-y divide-border rounded-xl border border-border bg-surface/50">
                                            {ord.paymentTransactions.map((transaction, transactionIndex) => {
                                              const statusLabel = transaction.status === 'approved'
                                                ? (locale === 'bn' ? 'অনুমোদিত' : 'Approved')
                                                : transaction.status === 'rejected'
                                                  ? (locale === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected')
                                                  : transaction.status === 'reversed'
                                                    ? (locale === 'bn' ? 'রিভার্সড' : 'Reversed')
                                                    : transaction.status === 'under_review'
                                                      ? (locale === 'bn' ? 'যাচাই চলছে' : 'Under review')
                                                      : (locale === 'bn' ? 'যাচাই বাকি' : 'Pending review');
                                              return (
                                                <li key={`${transaction.trxId}-${transactionIndex}`} className="flex flex-wrap items-center justify-between gap-2 p-3">
                                                  <div className="min-w-0 space-y-1">
                                                    <p className="text-[11px] text-muted">{formatLocaleDateTime(transaction.submittedAt, locale)} · {transaction.provider.toUpperCase()}</p>
                                                    <p className="break-all font-mono text-xs font-semibold text-ink">TrxID: {transaction.trxId}</p>
                                                  </div>
                                                  <div className="flex items-center gap-2">
                                                    <span className="font-display text-sm font-bold tabular-nums text-ink">{formatPoishaToBdt(transaction.amountPoisha, locale)}</span>
                                                    <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${transaction.status === 'approved' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : transaction.status === 'rejected' ? 'bg-danger/10 text-danger' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'}`}>{statusLabel}</span>
                                                  </div>
                                                </li>
                                              );
                                            })}
                                          </ul>
                                        ) : (
                                          <p className="rounded-xl border border-dashed border-border px-3 py-2 text-xs text-muted">{locale === 'bn' ? 'এখনো কোনো মোবাইল ফাইন্যান্স লেনদেন জমা হয়নি।' : 'No mobile-finance transaction has been submitted yet.'}</p>
                                        )}
                                      </section>

                                      {/* Quiet Financial & Delivery Strip */}
                                      <div className="px-4 sm:px-6 py-2.5 bg-surface/35 border-t border-border/70 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted">
                                        <span className="inline-flex items-center gap-1.5 min-w-0">
                                          <MapPin className="w-3.5 h-3.5 shrink-0 text-accent" aria-hidden="true" />
                                          <span className="truncate">
                                            {ord.upazilaNameBn}, {ord.districtNameBn}
                                          </span>
                                        </span>
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                                          <span>
                                            {locale === 'bn' ? 'ডেলিভারি:' : 'Delivery:'}{' '}
                                            {ord.deliveryChargePoisha === 0
                                              ? dict.common.freeDelivery
                                              : formatPoishaToBdt(ord.deliveryChargePoisha, locale)}
                                          </span>
                                          {ord.discountPoisha > 0 && (
                                            <span className="text-[#15803D]">
                                              {locale === 'bn' ? 'ছাড়:' : 'Discount:'} -
                                              {formatPoishaToBdt(ord.discountPoisha, locale)}
                                            </span>
                                          )}
                                          {ord.advancePaidPoisha > 0 && (
                                            <span className="text-[#15803D]">
                                              {locale === 'bn' ? 'অগ্রিম:' : 'Advance:'}{' '}
                                              {formatPoishaToBdt(ord.advancePaidPoisha, locale)}
                                            </span>
                                          )}
                                          {ord.codCollectablePoisha > 0 && (
                                            <span className="font-medium text-ink">
                                              {locale === 'bn' ? 'বাকি (COD):' : 'COD due:'}{' '}
                                              {formatPoishaToBdt(ord.codCollectablePoisha, locale)}
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      {/* Action Bar */}
                                      <div className="px-4 sm:px-6 py-3.5 border-t border-border bg-surface/50 space-y-3">
                                        {cardInvoiceError && (
                                          <p
                                            role="alert"
                                            className="text-xs font-medium text-danger p-3 rounded-lg border border-danger/30 bg-white"
                                          >
                                            {cardInvoiceError}
                                          </p>
                                        )}

                                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                                          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                                            <button
                                              type="button"
                                              disabled={isDownloading}
                                              onClick={() => void handleDownloadInvoice(ord.orderNo)}
                                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 rounded-lg border border-accent/40 bg-white text-ink hover:border-accent hover:bg-accent hover:text-white text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer transition-colors"
                                            >
                                              {isDownloading ? (
                                                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                                              ) : (
                                                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                                              )}
                                              <span>
                                                {isDownloading
                                                  ? locale === 'bn'
                                                    ? 'ইনভয়েস তৈরি হচ্ছে…'
                                                    : 'Preparing invoice…'
                                                  : locale === 'bn'
                                                    ? 'ইনভয়েস ডাউনলোড'
                                                    : 'Download invoice'}
                                              </span>
                                            </button>

                                            <Link
                                              href={`/order-tracking/${encodeURIComponent(
                                                ord.secureTrackingToken || ord.orderNo
                                              )}`}
                                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 rounded-lg border border-border bg-white text-ink hover:border-accent hover:text-accent text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                                            >
                                              <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                              <span>{locale === 'bn' ? 'ট্র্যাক ও বিস্তারিত' : 'Track & Details'}</span>
                                            </Link>

                                            {ord.status === 'delivered' &&
                                              ord.reviewProducts?.map((product) => (
                                                <Link
                                                  key={product.slug}
                                                  href={`/product/${encodeURIComponent(product.slug)}#reviews`}
                                                  className="inline-flex min-h-[44px] items-center justify-center px-3.5 rounded-lg border border-border bg-white text-ink hover:border-accent hover:text-accent text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                                                >
                                                  {locale === 'bn' ? `${product.name} — রিভিউ দিন` : `Review ${product.name}`}
                                                </Link>
                                              ))}

                                            {ord.status === 'delivered' && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setReturnTargetOrderNo(
                                                    returnTargetOrderNo === ord.orderNo ? null : ord.orderNo
                                                  );
                                                  setReturnFeedback(null);
                                                }}
                                                className="inline-flex min-h-[44px] items-center justify-center px-3.5 rounded-lg border border-[var(--store-terracotta)]/60 bg-white text-[var(--store-terracotta)] hover:bg-[var(--store-terracotta)] hover:text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                              >
                                                {locale === 'bn' ? 'রিটার্ন অনুরোধ' : 'Return'}
                                              </button>
                                            )}
                                          </div>

                                          <button
                                            type="button"
                                            onClick={() => handleReorder(ord)}
                                            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 px-4 rounded-lg bg-accent text-white hover:opacity-90 text-xs font-semibold whitespace-nowrap shrink-0 transition-opacity cursor-pointer"
                                          >
                                            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            <span>{locale === 'bn' ? 'পুনরায় অর্ডার' : 'Reorder'}</span>
                                          </button>
                                        </div>

                                        {returnTargetOrderNo === ord.orderNo && (
                                          <div className="w-full pt-4 mt-2 border-t border-border space-y-4">
                                            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink">
                                              {locale === 'bn'
                                                ? `${ord.orderNo}-এর জন্য রিটার্ন অনুরোধ ফর্ম`
                                                : `Return Request for ${ord.orderNo}`}
                                            </p>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                              <div className="space-y-1.5">
                                                <label
                                                  htmlFor={`ret-reason-${ord.orderNo}`}
                                                  className={editorialFieldLabel}
                                                >
                                                  {locale === 'bn' ? 'রিটার্নের কারণ *' : 'Reason *'}
                                                </label>
                                                <select
                                                  id={`ret-reason-${ord.orderNo}`}
                                                  value={returnReasonCode}
                                                  onChange={(e) =>
                                                    setReturnReasonCode(
                                                      e.target.value as typeof returnReasonCode
                                                    )
                                                  }
                                                  className={editorialSelectClass}
                                                >
                                                  <option value="quality_defect">
                                                    {locale === 'bn'
                                                      ? 'পণ্যের মান বা বুননে ত্রুটি (Quality Defect)'
                                                      : 'Quality Defect'}
                                                  </option>
                                                  <option value="damaged_in_transit">
                                                    {locale === 'bn'
                                                      ? 'পরিবহনে ক্ষতিগ্রস্ত (Damaged in Transit)'
                                                      : 'Damaged in Transit'}
                                                  </option>
                                                  <option value="wrong_item_sent">
                                                    {locale === 'bn'
                                                      ? 'ভুল পণ্য বা ভ্যারিয়েন্ট এসেছে (Wrong Item)'
                                                      : 'Wrong Item Sent'}
                                                  </option>
                                                  <option value="size_or_variant_mismatch">
                                                    {locale === 'bn'
                                                      ? 'মাপ বা সাইজ অমিল (Size Mismatch)'
                                                      : 'Size Mismatch'}
                                                  </option>
                                                </select>
                                              </div>
                                              <div className="space-y-1.5">
                                                <label
                                                  htmlFor={`ret-details-${ord.orderNo}`}
                                                  className={editorialFieldLabel}
                                                >
                                                  {locale === 'bn'
                                                    ? 'বিস্তারিত বিবরণ (কমপক্ষে ৫ অক্ষর) *'
                                                    : 'Details (Min 5 chars) *'}
                                                </label>
                                                <input
                                                  id={`ret-details-${ord.orderNo}`}
                                                  type="text"
                                                  value={returnDetailsBn}
                                                  onChange={(e) => setReturnDetailsBn(e.target.value)}
                                                  placeholder={
                                                    locale === 'bn'
                                                      ? 'যেমন: শাড়ির পাড়ে সামান্য সুতা ছেঁড়া রয়েছে...'
                                                      : 'Describe the issue...'
                                                  }
                                                  className={editorialInputClass}
                                                />
                                              </div>
                                            </div>
                                            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                                              <button
                                                type="button"
                                                onClick={() => setReturnTargetOrderNo(null)}
                                                className="min-h-[44px] px-4 rounded-lg border border-border text-ink font-mono text-[11px] uppercase tracking-[0.1em] hover:border-accent cursor-pointer"
                                              >
                                                {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                                              </button>
                                              <button
                                                type="button"
                                                disabled={
                                                  returnSubmitting || returnDetailsBn.trim().length < 5
                                                }
                                                onClick={() => handleSubmitReturnRequest(ord)}
                                                className="min-h-[44px] px-4 rounded-lg bg-accent text-white font-mono text-[11px] uppercase tracking-[0.1em] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                              >
                                                {returnSubmitting
                                                  ? locale === 'bn'
                                                    ? 'জমা হচ্ছে...'
                                                    : 'Submitting...'
                                                  : locale === 'bn'
                                                  ? 'রিটার্ন জমা দিন'
                                                  : 'Submit Return'}
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    </article>
                                  );
                                })}
                              </div>
                            )}
                          </>
                        )}

                        {returnFeedback && (
                          <p
                            className={`text-xs font-medium p-3.5 rounded-lg border ${
                              returnFeedback.type === 'success'
                                ? 'text-success border-success/35 bg-surface'
                                : 'text-danger border-danger/35 bg-surface'
                            }`}
                          >
                            {returnFeedback.text}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </section>

              </div>
            )}

            {/* 5. Tab Panel 3: Dedicated Personal Profile + Clean Addresses (Zero Duplication) */}
            {isAuthenticated && activeTab === 'addresses' && (
              <div className="flex flex-col gap-5 sm:gap-6">
                {verifiedPhone ? (
                  <>
                    {/* 5A. Dedicated Personal Information Card (Name, Mobile, Email) */}
                    <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-4 sm:space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-3">
                            <span aria-hidden="true" className={sectionIconChip}>
                              <ContactRound className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                            </span>
                            <h2 className="font-display text-2xl sm:text-[1.65rem] font-semibold text-ink">
                              {locale === 'bn' ? 'ব্যক্তিগত তথ্য' : 'Personal Information'}
                            </h2>
                          </div>
                          <p className="text-xs text-ink/65 mt-1.5">
                            {locale === 'bn'
                              ? 'আপনার নাম, মোবাইল নম্বর ও ইমেইল এখান থেকে আপডেট করুন।'
                              : 'Keep your name, mobile number, and email updated for order notifications.'}
                          </p>
                        </div>
                      </div>

                      <form onSubmit={handleSavePersonalProfile} className="space-y-5">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div className="space-y-1.5">
                            <label htmlFor="prof-name" className={editorialFieldLabel}>
                              {locale === 'bn' ? 'পূর্ণ নাম *' : 'Full Name *'}
                            </label>
                            <input
                              id="prof-name"
                              type="text"
                              value={profName}
                              onChange={(e) => setProfName(e.target.value)}
                              placeholder={locale === 'bn' ? 'আপনার পূর্ণ নাম' : 'Your full name'}
                              minLength={2}
                              maxLength={120}
                              autoComplete="name"
                              required
                              className={editorialInputClass}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label htmlFor="prof-phone" className={editorialFieldLabel}>
                              {locale === 'bn' ? 'মোবাইল নম্বর' : 'Mobile Number'}
                            </label>
                            <input
                              id="prof-phone"
                              type="tel"
                              inputMode="tel"
                              value={profPhone}
                              onChange={(e) => setProfPhone(e.target.value)}
                              placeholder="01XXXXXXXXX"
                              autoComplete="tel"
                              maxLength={30}
                              className={`${editorialInputClass} font-mono`}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label htmlFor="prof-email" className={editorialFieldLabel}>
                              {locale === 'bn' ? 'ইমেইল' : 'Email Address'}
                            </label>
                            <input
                              id="prof-email"
                              type="email"
                              inputMode="email"
                              value={profEmail}
                              onChange={(e) => setProfEmail(e.target.value)}
                              placeholder="name@example.com"
                              autoComplete="email"
                              maxLength={254}
                              className={editorialInputClass}
                            />
                          </div>
                        </div>

                        {personalFeedback && (
                          <p
                            role={personalFeedback.type === 'success' ? 'status' : 'alert'}
                            className={`flex items-start gap-2 text-xs font-medium p-3 rounded-lg border ${
                              personalFeedback.type === 'success'
                                ? 'text-success border-success/35 bg-surface'
                                : 'text-danger border-danger/35 bg-surface'
                            }`}
                          >
                            {personalFeedback.type === 'success' && (
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            )}
                            <span>{personalFeedback.text}</span>
                          </p>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={personalSaving}
                            className={`${primaryEditorialBtn} w-full sm:w-auto`}
                          >
                            {personalSaving
                              ? locale === 'bn'
                                ? 'সংরক্ষণ হচ্ছে...'
                                : 'Saving...'
                              : locale === 'bn'
                              ? 'তথ্য সংরক্ষণ করুন'
                              : 'Save Profile'}
                          </button>
                        </div>
                      </form>
                    </section>

                    {/* 5A-2. Merged security panel — password reset/change + two-factor settings.
                        This is the ONLY 2FA render in the account section: the History-tab card,
                        the standalone Change Password form and the profile duplicate were removed. */}
                    <section id="customer-2fa-section" className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <span aria-hidden="true" className={sectionIconChip}>
                            <ShieldCheck className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                          </span>
                          <div>
                            <h2 className="font-display text-2xl sm:text-[1.65rem] font-semibold text-ink">
                              {locale === 'bn' ? 'পাসওয়ার্ড রিসেট ও টু-ফ্যাক্টর সেটিংস (2FA)' : 'Password Reset & Two-Factor Settings (2FA)'}
                            </h2>
                            <p className="text-xs text-ink/65 mt-0.5">
                              {locale === 'bn'
                                ? 'এক প্যানেলে পাসওয়ার্ড পরিবর্তন করুন এবং যেকোনো ফ্রি ওপেন-সোর্স অথেনটিকেটর অ্যাপ দিয়ে 2FA চালু রেখে অ্যাকাউন্ট সুরক্ষিত করুন।'
                                : 'Change your password and protect your account with any free open-source TOTP authenticator app — both in one panel.'}
                            </p>
                          </div>
                        </div>
                      </div>
                      <AccountSecurity
                        locale={locale}
                        mode="customer"
                        embedded
                        defaultOpen
                        showProfileNameForm={false}
                        showPasswordChange={!authBypassed}
                        accountLabel={verifiedPhone}
                        initialTotpActive={totpEnabled}
                        isBypassSession={authBypassed}
                        onSecurityChanged={({ totpActive }) => {
                          if (typeof totpActive === 'boolean') setTotpEnabled(totpActive);
                        }}
                      />
                    </section>

                    {/* 5B. Clean Default Delivery Address Card (No Duplicate Name/Phone/Zone Walls) */}
                    <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-4 sm:space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-3">
                            <span aria-hidden="true" className={sectionIconChip}>
                              <MapPin className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                            </span>
                            <h2 className="font-display text-xl sm:text-[1.65rem] font-semibold text-ink">
                              {locale === 'bn'
                                ? 'ডিফল্ট ডেলিভারি ঠিকানা'
                                : 'Default Delivery Address'}
                            </h2>
                          </div>
                          <p className="text-xs text-ink/65 mt-1.5">
                            {locale === 'bn'
                              ? 'চেকআউটে স্বয়ংক্রিয়ভাবে এই ঠিকানা যুক্ত হবে।'
                              : 'Automatically pre-filled when you place an order.'}
                          </p>
                        </div>
                        <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 px-3 py-1 rounded-lg bg-surface border border-border font-mono text-[11px] text-ink/75">
                          <MapPin className="w-3.5 h-3.5 text-[var(--store-terracotta)] shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {profCourier.recipientCity} → {profCourier.recipientZone} ({profPostCode || profCourier.postCode})
                          </span>
                        </span>
                      </div>

                      <form onSubmit={handleSaveDefaultProfile} className="space-y-5">
                        {/* Unified Address Cascade: Quick Search -> Division -> District -> Upazila -> Area -> Post Office -> Post Code */}
                        <BangladeshAddressPicker
                          variant="account"
                          locale={locale}
                          idPrefix="prof"
                          divisionId={profDivisionId}
                          districtId={profDistrictId}
                          upazilaId={profUpazilaId}
                          area={profLocalityArea}
                          postOffice={profPostOffice}
                          postCode={profPostCode}
                          onChange={(patch) => {
                            setProfDivisionId(patch.divisionId);
                            setProfDistrictId(patch.districtId);
                            setProfUpazilaId(patch.upazilaId);
                            setProfLocalityArea(patch.area);
                            setProfPostOffice(patch.postOffice);
                            setProfPostCode(patch.postCode);
                          }}
                        />

                        {/* Street Address (House No., Road) & Landmark (Always Last) */}
                        <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr] gap-4">
                          <div className="space-y-1.5">
                            <label htmlFor="prof-street" className={editorialFieldLabel}>
                              {locale === 'bn'
                                ? 'স্ট্রিট অ্যাড্রেস (বাসা নং, রোড) *'
                                : 'Street Address (House No., Road) *'}
                            </label>
                            <input
                              id="prof-street"
                              type="text"
                              value={profStreet}
                              onChange={(e) => setProfStreet(e.target.value)}
                              placeholder={
                                locale === 'bn'
                                  ? 'যেমন: বাসা ২৪, রোড ৭/এ, ফ্ল্যাট ৩বি'
                                  : 'e.g. House 24, Road 7/A, Flat 3B'
                              }
                              minLength={6}
                              maxLength={500}
                              autoComplete="street-address"
                              required
                              className={editorialInputClass}
                            />
                            <p className="text-[11px] text-ink/55">
                              {locale === 'bn'
                                ? 'কমপক্ষে ৬ অক্ষর — বাসা নম্বর ও রোড লিখুন (কুরিয়ার সিটি, জোন ও এরিয়া স্বয়ংক্রিয়ভাবে যুক্ত হবে)।'
                                : 'Minimum 6 characters — enter house & road (courier city, zone & area are auto-synced).'}
                            </p>
                          </div>

                          <div className="space-y-1.5">
                            <label htmlFor="prof-landmark" className={editorialFieldLabel}>
                              {locale === 'bn' ? 'ল্যান্ডমার্ক / পরিচিত স্থান (ঐচ্ছিক)' : 'Landmark (Optional)'}
                            </label>
                            <input
                              id="prof-landmark"
                              type="text"
                              value={profLandmark}
                              onChange={(e) => setProfLandmark(e.target.value)}
                              placeholder={
                                locale === 'bn' ? 'যেমন: ওভারব্রিজের পাশে' : 'e.g. Near Overbridge'
                              }
                              maxLength={200}
                              className={editorialInputClass}
                            />
                          </div>
                        </div>

                        {profileFeedback && (
                          <p
                            role={profileFeedback.type === 'success' ? 'status' : 'alert'}
                            className={`flex items-start gap-2 text-xs font-medium p-3 rounded-lg border ${
                              profileFeedback.type === 'success'
                                ? 'text-success border-success/35 bg-surface'
                                : 'text-danger border-danger/35 bg-surface'
                            }`}
                          >
                            {profileFeedback.type === 'success' && (
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            )}
                            <span>{profileFeedback.text}</span>
                          </p>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={profileSaving}
                            className={`${primaryEditorialBtn} w-full sm:w-auto`}
                          >
                            {profileSaving
                              ? locale === 'bn'
                                ? 'সংরক্ষণ হচ্ছে...'
                                : 'Updating...'
                              : locale === 'bn'
                              ? 'ঠিকানা আপডেট করুন'
                              : 'Update Address'}
                          </button>
                        </div>
                      </form>
                    </section>
                  </>
                ) : (
                  <section className="bg-white p-4 sm:p-8 rounded-xl border border-border flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-xl font-semibold text-ink">
                        {locale === 'bn' ? 'ব্যক্তিগত প্রোফাইল সংরক্ষণ করুন' : 'Sign in to manage your profile'}
                      </h2>
                      <p className="text-xs text-ink/70">
                        {locale === 'bn'
                          ? 'নাম, মোবাইল, ইমেইল এবং ডিফল্ট ডেলিভারি ঠিকানা সিঙ্ক করতে লগইন করুন।'
                          : 'Sign in to save your name, mobile, email, and default checkout address.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectAccountTab('orders')}
                      className={`${primaryEditorialBtn} w-full sm:w-auto`}
                    >
                      {locale === 'bn' ? 'লগইন করুন' : 'Sign In'}
                    </button>
                  </section>
                )}

                {/* 5C. Saved Address Book + On-Demand Add New Address Panel */}
                <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-4 sm:space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                    <div>
                      <h2 className="font-display text-2xl sm:text-[1.65rem] font-semibold text-ink">
                        {locale === 'bn' ? 'অতিরিক্ত সংরক্ষিত ঠিকানা' : 'Saved Addresses'}
                      </h2>
                      <p className="text-xs text-ink/65 mt-0.5">
                        {locale === 'bn'
                          ? `বাসা, অফিস বা উপহারের ঠিকানা সংরক্ষণ করুন (${formatLocaleNumber(savedAddresses.length, locale)})`
                          : `Save home, office, or gift delivery addresses (${savedAddresses.length})`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsAddAddressOpen((prev) => !prev)}
                      aria-expanded={isAddAddressOpen}
                      className={outlineEditorialBtn}
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {isAddAddressOpen
                          ? locale === 'bn'
                            ? 'বন্ধ করুন'
                            : 'Close Form'
                          : locale === 'bn'
                          ? 'নতুন ঠিকানা যোগ করুন'
                          : 'Add New Address'}
                      </span>
                    </button>
                  </div>

                  {savedAddresses.length === 0 && !isAddAddressOpen ? (
                    <div className="p-6 rounded-xl bg-surface border border-border text-center space-y-2">
                      <p className="text-sm text-ink/75">
                        {locale === 'bn'
                          ? 'এখনো কোনো অতিরিক্ত ঠিকানা সংরক্ষণ করা হয়নি।'
                          : 'No extra delivery addresses saved yet.'}
                      </p>
                      <p className="text-xs text-ink/55">
                        {locale === 'bn'
                          ? 'অফিস বা পরিবারের ঠিকানা যুক্ত করতে উপরের "নতুন ঠিকানা যোগ করুন" বাটনে ক্লিক করুন।'
                          : 'Click "Add New Address" above to save an office or family address.'}
                      </p>
                    </div>
                  ) : null}

                  {savedAddresses.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {savedAddresses.map((addr) => {
                        const dist = getDistrictById(addr.districtId);
                        const upz = getUpazilaById(addr.upazilaId);
                        const savedLocality =
                          addr.area?.trim() ||
                          extractLocalityArea(addr.recipientArea, addr.streetAddress);
                        const geo = deriveCourierFieldsFromAddress({
                          districtId: addr.districtId,
                          upazilaId: addr.upazilaId,
                          area: savedLocality,
                          streetAddress: addr.streetAddress,
                          postCode: addr.postCode,
                        });
                        return (
                          <div
                            key={addr.id}
                            className="p-4 border border-border rounded-xl bg-surface flex flex-col justify-between gap-3 text-xs"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.08em] text-ink/65">
                                  <span className="font-bold text-ink">{addr.label}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{geo.postCode}</span>
                                </div>
                                <p className="font-medium text-sm text-ink pt-0.5">
                                  {addr.streetAddress}
                                </p>
                                <p className="text-ink/70">
                                  {savedLocality ? `${savedLocality}, ` : ''}
                                  {addr.postOffice ? `${addr.postOffice}, ` : ''}
                                  {locale === 'bn' ? upz?.name_bn : upz?.name_en},{' '}
                                  {locale === 'bn' ? dist?.name_bn : dist?.name_en}
                                  {addr.landmark ? ` (${addr.landmark})` : ''}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      locale === 'bn'
                                        ? 'এই ঠিকানাটি মুছে ফেলবেন?'
                                        : 'Remove this address?'
                                    )
                                  ) {
                                    handleRemoveAddress(addr.id);
                                  }
                                }}
                                aria-label={uiText('Remove address', locale)}
                                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-ink/50 hover:text-danger cursor-pointer rounded-lg hover:bg-white transition-colors shrink-0"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>

                            {verifiedPhone && (
                              <div className="pt-2 border-t border-border/80 flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-ink/55 truncate">
                                  {geo.recipientCity} → {geo.recipientZone}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handlePromoteAddressToDefault(addr)}
                                  className="inline-flex min-h-[36px] items-center font-mono text-[11px] uppercase tracking-[0.06em] text-ink hover:text-[var(--store-terracotta)] underline underline-offset-4 cursor-pointer"
                                >
                                  {locale === 'bn' ? 'ডিফল্ট হিসেবে ব্যবহার করুন' : 'Use as Default'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* On-Demand Unified Add New Address Form */}
                  {isAddAddressOpen && (
                    <form
                      onSubmit={handleSaveAddress}
                      className="p-4 sm:p-6 rounded-xl bg-surface border border-border space-y-4"
                    >
                      <div className="space-y-1.5">
                        <label htmlFor="addr-label" className={editorialFieldLabel}>
                          {locale === 'bn'
                            ? 'ঠিকানার নাম (বাসা / অফিস)'
                            : 'Address Label (Home / Office)'}
                        </label>
                        <input
                          id="addr-label"
                          type="text"
                          value={addrLabel}
                          onChange={(e) => setAddrLabel(e.target.value)}
                          placeholder={locale === 'bn' ? 'যেমন: অফিস' : 'e.g. Office'}
                          className={editorialInputClass}
                        />
                      </div>

                      {/* Unified Address Cascade: Quick Search -> Division -> District -> Upazila -> Area -> Post Office -> Post Code */}
                      <BangladeshAddressPicker
                        variant="account"
                        locale={locale}
                        idPrefix="addr"
                        divisionId={addrDivisionId}
                        districtId={addrDistrictId}
                        upazilaId={addrUpazilaId}
                        area={addrLocalityArea}
                        postOffice={addrPostOffice}
                        postCode={addrPostCode}
                        onChange={(patch) => {
                          setAddrDivisionId(patch.divisionId);
                          setAddrDistrictId(patch.districtId);
                          setAddrUpazilaId(patch.upazilaId);
                          setAddrLocalityArea(patch.area);
                          setAddrPostOffice(patch.postOffice);
                          setAddrPostCode(patch.postCode);
                        }}
                      />

                      <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr] gap-4">
                        <div className="space-y-1.5">
                          <label htmlFor="addr-street" className={editorialFieldLabel}>
                            {locale === 'bn'
                              ? 'স্ট্রিট অ্যাড্রেস (বাসা নং, রোড) *'
                              : 'Street Address (House No., Road) *'}
                          </label>
                          <input
                            id="addr-street"
                            type="text"
                            value={addrStreet}
                            onChange={(e) => setAddrStreet(e.target.value)}
                            placeholder={
                              locale === 'bn'
                                ? 'যেমন: বাসা ২৪, রোড ৭/এ'
                                : 'e.g. House 24, Road 7/A'
                            }
                            required
                            className={editorialInputClass}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="addr-landmark" className={editorialFieldLabel}>
                            {locale === 'bn' ? 'ল্যান্ডমার্ক / পরিচিত স্থান (ঐচ্ছিক)' : 'Landmark (Optional)'}
                          </label>
                          <input
                            id="addr-landmark"
                            type="text"
                            value={addrLandmark}
                            onChange={(e) => setAddrLandmark(e.target.value)}
                            placeholder={
                              locale === 'bn' ? 'যেমন: ওভারব্রিজের পাশে' : 'e.g. Near Overbridge'
                            }
                            className={editorialInputClass}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2.5 sm:gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => setIsAddAddressOpen(false)}
                          className="min-h-[44px] px-4 rounded-lg border border-border bg-white text-ink font-mono text-xs uppercase tracking-[0.1em] hover:border-accent cursor-pointer"
                        >
                          {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                        </button>
                        <button type="submit" className={primaryEditorialBtn}>
                          <span>{locale === 'bn' ? 'ঠিকানা সংরক্ষণ করুন' : 'Save Address'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </section>

              </div>
            )}

            {/* 6. Tab Panel 4: Saved Wishlist Section */}
            {activeTab === 'wishlist' && (
              <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-5 sm:space-y-6">
                <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-4">
                  <h2 className="font-display text-xl sm:text-[1.75rem] font-semibold text-ink">
                    {dict.common.wishlist} ({formatLocaleNumber(wishlistedProducts.length, locale)})
                  </h2>
                  {wishlistedProducts.length > 0 && (
                    <button
                      type="button"
                      onClick={clearWishlist}
                      className="inline-flex min-h-[36px] items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--store-terracotta)] hover:underline underline-offset-4 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{locale === 'bn' ? 'সব মুছুন' : 'Clear All'}</span>
                    </button>
                  )}
                </div>

                {wishlistedProducts.length === 0 ? (
                  <EmptyState
                    icon={<Heart className="w-6 h-6" aria-hidden="true" />}
                    title={
                      locale === 'bn'
                        ? 'আপনার পছন্দের তালিকায় কোনো পণ্য নেই'
                        : 'Your wishlist is empty'
                    }
                    description={
                      locale === 'bn'
                        ? 'পণ্যের কার্ডের হার্ট আইকনে ট্যাপ করে পরবর্তীতে কেনার জন্য সেভ করে রাখুন।'
                        : 'Tap the heart icon on any product card to save items for later.'
                    }
                    actionLabel={dict.common.continueShopping}
                    onAction={() => navigate('/')}
                  />
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-6 sm:gap-6">
                    {wishlistedProducts.map((product) => (
                      <ProductCard key={product.productId} product={product} />
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </StorefrontShell>
  );
}
