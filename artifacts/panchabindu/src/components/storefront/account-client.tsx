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
  Lock,
  Star,
  KeyRound,
  Link2,
  AlertTriangle,
  Pencil,
} from 'lucide-react';
import { AccountSecurity } from '@/components/security/account-security';
import { normalizeTotpCodeInput } from '@/components/security/two-factor-setup';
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
import { useCustomerAuthModal } from '@/store/use-customer-auth-modal';
import { EmptyState } from '../ui/primitives';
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

function getReturnWindowInfo(
  ord: PublicOrderTrackingDTO,
  returnWindowHours: number,
  nowMs: number,
): { eligible: boolean; expired: boolean; remainingLabel: string | null; isOverride: boolean } {
  if (ord.status !== 'delivered') {
    return { eligible: false, expired: false, remainingLabel: null, isOverride: false };
  }
  if (ord.returnPolicyOverrideAt) {
    return { eligible: true, expired: false, remainingLabel: null, isOverride: true };
  }
  if (!ord.deliveredAt) {
    return { eligible: true, expired: false, remainingLabel: null, isOverride: false };
  }
  const deliveredMs = Date.parse(ord.deliveredAt);
  if (!Number.isFinite(deliveredMs)) {
    return { eligible: true, expired: false, remainingLabel: null, isOverride: false };
  }
  const windowMs = Math.max(1, returnWindowHours) * 3_600_000;
  const remainingMs = deliveredMs + windowMs - nowMs;
  if (remainingMs <= 0) {
    return { eligible: false, expired: true, remainingLabel: null, isOverride: false };
  }
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return {
    eligible: true,
    expired: false,
    remainingLabel: `${hours}h ${mins}m`,
    isOverride: false,
  };
}

export interface SavedCustomerAddress {
  id: string;
  label: string;
  addressType?: 'home' | 'office' | 'business' | 'other';
  recipientName?: string;
  deliveryPhone?: string;
  isDefault?: boolean;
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
  const openAuthModal = useCustomerAuthModal((s) => s.openAuthModal);
  const sessionVersion = useCustomerAuthModal((s) => s.sessionVersion);
  const notifySessionChanged = useCustomerAuthModal((s) => s.notifySessionChanged);

  const explicitTabRef = React.useRef(
    Boolean(new URLSearchParams(searchString).get('tab')),
  );
  const urlAuthPromptOpenedRef = React.useRef(false);

  const [activeTab, setActiveTab] = React.useState<
    'tracking' | 'orders' | 'addresses' | 'wishlist'
  >(() => {
    const tab = new URLSearchParams(searchString).get('tab');
    return tab === 'wishlist' || tab === 'tracking'
      ? tab
      : tab === 'orders' || tab === 'addresses'
      ? tab
      : 'tracking';
  });

  React.useEffect(() => {
    const params = new URLSearchParams(searchString);
    const tab = params.get('tab');
    const modeParam = params.get('mode');
    if (tab === 'login') {
      setActiveTab('tracking');
      openAuthModal({ mode: modeParam === 'register' ? 'register' : 'login' });
      return;
    }
    if (tab === 'orders' || tab === 'addresses' || tab === 'wishlist' || tab === 'tracking') {
      explicitTabRef.current = true;
      setActiveTab(tab);
    }
  }, [searchString, openAuthModal]);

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
  const [guestLookupOrderNo, setGuestLookupOrderNo] = React.useState('');
  const [guestLookupPhone, setGuestLookupPhone] = React.useState('');
  const [guestLookupLoading, setGuestLookupLoading] = React.useState(false);
  const [guestLookupError, setGuestLookupError] = React.useState<string | null>(null);
  const [guestLookupResult, setGuestLookupResult] = React.useState<PublicOrderTrackingDTO | null>(null);
  const [recentOrders, setRecentOrders] = React.useState<string[]>([]);

  const [loginPhone, setLoginPhone] = React.useState('');
  const [registerFullName, setRegisterFullName] = React.useState('');
  const [registerPhone, setRegisterPhone] = React.useState('');
  const [registerEmail, setRegisterEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [registering, setRegistering] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [verifiedPhone, setVerifiedPhone] = React.useState<string | null>(null);
  const [customerPublicId, setCustomerPublicId] = React.useState<string>('');
  const [mustChangePassword, setMustChangePassword] = React.useState(false);
  const [returnWindowHours, setReturnWindowHours] = React.useState<number>(24);
  const [nowMs, setNowMs] = React.useState<number>(() => Date.now());
  // Signed-in state must not depend on a phone number: email accounts have no phone yet.
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [guestLookupOpen, setGuestLookupOpen] = React.useState(false);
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

  // OTP Password Reset State
  const [otpResetOpen, setOtpResetOpen] = React.useState(false);
  const [otpResetIdentifier, setOtpResetIdentifier] = React.useState('');
  const [otpResetSent, setOtpResetSent] = React.useState(false);
  const [otpResetCode, setOtpResetCode] = React.useState('');
  const [otpResetNewPassword, setOtpResetNewPassword] = React.useState('');
  const [otpResetBusy, setOtpResetBusy] = React.useState(false);
  const [otpResetFeedback, setOtpResetFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // OTP-Verified Email Change State
  const [emailChangeInput, setEmailChangeInput] = React.useState('');
  const [emailChangeOtpSent, setEmailChangeOtpSent] = React.useState(false);
  const [emailChangeOtp, setEmailChangeOtp] = React.useState('');
  const [emailChangeBusy, setEmailChangeBusy] = React.useState(false);

  // OTP-Verified Guest Order Claiming State
  const initialClaimParams = React.useMemo(() => {
    const p = new URLSearchParams(searchString);
    return {
      orderNo: p.get('claimOrder') ?? '',
      phone: p.get('claimPhone') ?? '',
    };
  }, [searchString]);
  const [claimPanelOpen, setClaimPanelOpen] = React.useState(() => Boolean(initialClaimParams.orderNo || initialClaimParams.phone));
  const [claimOrderNo, setClaimOrderNo] = React.useState(initialClaimParams.orderNo);
  const [claimPhone, setClaimPhone] = React.useState(initialClaimParams.phone);
  const [claimOtpSent, setClaimOtpSent] = React.useState(false);
  const [claimOtpCode, setClaimOtpCode] = React.useState('');
  const [claimBusy, setClaimBusy] = React.useState(false);
  const [claimFeedback, setClaimFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Saved Delivery Addresses (Backend-Synced Multi-Address Book)
  const [savedAddresses, setSavedAddresses] = React.useState<SavedCustomerAddress[]>([]);
  const [isAddAddressOpen, setIsAddAddressOpen] = React.useState(false);
  const [editingAddressId, setEditingAddressId] = React.useState<string | null>(null);
  const [addrSaving, setAddrSaving] = React.useState(false);
  const [addrFeedback, setAddrFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [addrType, setAddrType] = React.useState<'home' | 'office' | 'business' | 'other'>('home');
  const [addrLabel, setAddrLabel] = React.useState('');
  const [addrRecipientName, setAddrRecipientName] = React.useState('');
  const [addrDeliveryPhone, setAddrDeliveryPhone] = React.useState('');
  const [addrIsDefault, setAddrIsDefault] = React.useState(false);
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

  // Policy-Aware Return Request State (24h window + partial item selection + evidence URLs)
  const [returnTargetOrderNo, setReturnTargetOrderNo] = React.useState<string | null>(null);
  const [returnReasonCode, setReturnReasonCode] = React.useState<
    'damaged_in_transit' | 'wrong_item_sent' | 'quality_defect' | 'size_or_variant_mismatch' | 'missing_parts'
  >('quality_defect');
  const [returnDetailsBn, setReturnDetailsBn] = React.useState('');
  const [returnSelectedItems, setReturnSelectedItems] = React.useState<Record<string, number>>({});
  const [returnEvidenceText, setReturnEvidenceText] = React.useState('');
  const [returnSubmitting, setReturnSubmitting] = React.useState(false);
  const [returnFeedback, setReturnFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Inline Verified Review State
  const [reviewTargetKey, setReviewTargetKey] = React.useState<string | null>(null);
  const [reviewRating, setReviewRating] = React.useState<number>(5);
  const [reviewComment, setReviewComment] = React.useState('');
  const [reviewEvidenceText, setReviewEvidenceText] = React.useState('');
  const [reviewSubmitting, setReviewSubmitting] = React.useState(false);
  const [reviewFeedback, setReviewFeedback] = React.useState<{
    key: string;
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  React.useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  React.useEffect(() => {
    if (initialClaimParams.orderNo || initialClaimParams.phone) {
      setClaimPanelOpen(true);
      if (initialClaimParams.orderNo) setClaimOrderNo(initialClaimParams.orderNo);
      if (initialClaimParams.phone) setClaimPhone(initialClaimParams.phone);
    }
  }, [initialClaimParams.orderNo, initialClaimParams.phone]);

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
          customerPublicId?: string;
          fullName?: string;
          phone?: string;
          customerPhone?: string;
          customerEmail?: string | null;
          mustChangePassword?: boolean;
          returnWindowHours?: number;
          identifier?: string;
          totpEnabled?: boolean;
          savedAddresses?: SavedCustomerAddress[];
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
        if (typeof data.returnWindowHours === 'number' && data.returnWindowHours > 0) {
          setReturnWindowHours(data.returnWindowHours);
        }
        if (!data.authenticated) {
          // A session may have expired since this page was last loaded. Never
          // keep showing the previous customer's data after the server says guest.
          setVerifiedPhone(null);
          setCustomerPublicId('');
          setMustChangePassword(false);
          setIsAuthenticated(false);
          setCustomerOrders([]);
          setDeliveryProfile(null);
          setSavedAddresses([]);
          setAuthBypassed(false);
          setTotpEnabled(false);
          const urlParams = new URLSearchParams(window.location.search);
          const reqTab = urlParams.get('tab');
          const modeParam = urlParams.get('mode');
          setActiveTab((prev) => (prev === 'wishlist' ? 'wishlist' : 'tracking'));
          if (
            !urlAuthPromptOpenedRef.current &&
            (reqTab === 'orders' || reqTab === 'addresses' || reqTab === 'login' || modeParam === 'register' || modeParam === 'login')
          ) {
            urlAuthPromptOpenedRef.current = true;
            openAuthModal({
              mode: modeParam === 'register' ? 'register' : 'login',
              targetTab: reqTab === 'orders' || reqTab === 'addresses' ? reqTab : null,
              onSuccess: () => {
                if (reqTab === 'orders' || reqTab === 'addresses') setActiveTab(reqTab);
              },
            });
          }
          return;
        }
        const resolvedPhone = data.phone || data.customerPhone || data.identifier || '';
        setVerifiedPhone(data.identifier || resolvedPhone || data.customerPublicId || 'member');
        setCustomerPublicId(data.customerPublicId || '');
        setMustChangePassword(Boolean(data.mustChangePassword));
        setIsAuthenticated(true);
        if (!explicitTabRef.current) {
          setActiveTab('orders');
        }
        setAuthBypassed(Boolean(data.authBypassed));
        setTotpEnabled(Boolean(data.totpEnabled));
        setLoginPhone(data.identifier || resolvedPhone);
        setCustomerOrders(Array.isArray(data.orders) ? data.orders : []);
        if (Array.isArray(data.savedAddresses)) {
          setSavedAddresses(
            data.savedAddresses.map((a) => ({
              ...a,
              landmark: a.landmark ?? '',
            })),
          );
        }
        const prof = data.deliveryProfile ?? null;
        setDeliveryProfile(prof);
        setProfName(data.fullName || prof?.customerName || '');
        setProfPhone(resolvedPhone || prof?.customerPhone || '');
        setProfEmail(data.customerEmail ?? prof?.customerEmail ?? '');
        setEmailChangeInput(data.customerEmail ?? prof?.customerEmail ?? '');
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
      })
      .catch(() => {
        if (!disposed) setAuthError(locale === 'bn' ? 'অ্যাকাউন্টের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।' : 'Could not load your account. Please try again.');
      }).finally(() => { window.clearTimeout(sessionTimer); if (!disposed) setSessionLoading(false); });
    const frame = window.requestAnimationFrame(() => {
      try {
        const recent: unknown = JSON.parse(window.localStorage.getItem('bg_recent_orders') ?? '[]');
        if (Array.isArray(recent)) setRecentOrders(recent.filter((value): value is string => typeof value === 'string').slice(0, 10));
      } catch {
        // Ignore storage read errors
      }
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'orders' || tab === 'addresses' || tab === 'wishlist' || tab === 'tracking') setActiveTab(tab);
    });
    return () => { disposed = true; window.clearTimeout(sessionTimer); controller.abort(); window.cancelAnimationFrame(frame); };
  }, [sessionRetry, sessionVersion, locale, openAuthModal]);

  // Guests can freely browse `tracking` (Order Status) and `wishlist`.
  // Clicking `orders` (History) or `addresses` (Profile & Addresses) while signed out opens the Sign-In / Sign-Up popup.
  const selectAccountTab = (tab: 'tracking' | 'orders' | 'addresses' | 'wishlist') => {
    explicitTabRef.current = true;
    if (tab === 'wishlist' || tab === 'tracking') {
      setActiveTab(tab);
      return;
    }
    if (!isAuthenticated) {
      openAuthModal({
        mode: 'login',
        targetTab: tab,
        onSuccess: () => {
          setActiveTab(tab);
        },
      });
      return;
    }
    setActiveTab(tab);
  };

  const handleCopyUserId = async () => {
    const copyVal = customerPublicId || verifiedPhone;
    if (!copyVal) return;
    try {
      await navigator.clipboard.writeText(copyVal);
      setIsCopiedId(true);
      setTimeout(() => setIsCopiedId(false), 1500);
    } catch {
      setAuthError('কপি করা যায়নি। আইডি নির্বাচন করে কপি করুন।');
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
      setCustomerPublicId('');
      setMustChangePassword(false);
      setIsAuthenticated(false);
      setActiveTab('tracking');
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
      setSavedAddresses([]);
      try {
        window.localStorage.removeItem('bg_recent_orders');
        window.localStorage.removeItem('bg_saved_addresses');
      } catch {
        // ignore storage errors
      }
      setPassword('');
      notifySessionChanged();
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

  const handleGuestOrderStatusLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuestLookupError(null);
    setGuestLookupResult(null);
    const cleanOrder = guestLookupOrderNo.trim();
    const cleanPhone = guestLookupPhone.trim();
    if (!cleanOrder && !orderLookupNo.trim()) {
      setGuestLookupError(locale === 'bn' ? 'অর্ডার নম্বর এবং অর্ডারের মোবাইল নম্বর দিন।' : 'Enter your order number and mobile number.');
      return;
    }
    setGuestLookupLoading(true);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          cleanOrder.startsWith('trk_')
            ? { action: 'guest_order_status', trackingToken: cleanOrder }
            : { action: 'guest_order_status', orderNo: cleanOrder, phone: cleanPhone },
        ),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        order?: PublicOrderTrackingDTO;
      };
      if (!res.ok || !data.success || !data.order) {
        setGuestLookupError(
          data.errorBn ??
            (locale === 'bn'
              ? 'প্রদত্ত তথ্যের সাথে মিলছে এমন কোনো অর্ডার পাওয়া যায়নি।'
              : 'No matching order was found.'),
        );
      } else {
        setGuestLookupResult(data.order);
      }
    } catch {
      setGuestLookupError(locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' : 'Network error. Please try again.');
    } finally {
      setGuestLookupLoading(false);
    }
  };

  const handlePasswordAuth = async (e: React.FormEvent) => {
    e.preventDefault(); setAuthError(null); setAuthNotice(null); setAuthLoading(true);
    try {
      const identifier = loginPhone.trim();
      const analyticsVid = analyticsEnabled() ? getAnalyticsVisitorId() : null;
      const analyticsFields = analyticsVid
        ? { vid: analyticsVid, consentChoice: getConsent()?.choice === 'choose' ? ('choose' as const) : ('accept' as const) }
        : {};

      if (!mfaChallengeToken && registering) {
        if (registerFullName.trim().length < 2) {
          setAuthError(locale === 'bn' ? 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে।' : 'Full name must be at least 2 characters.');
          setAuthLoading(false);
          return;
        }
        if (registerPhone.trim().length < 10) {
          setAuthError(locale === 'bn' ? 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' : 'Enter a valid 11-digit mobile number.');
          setAuthLoading(false);
          return;
        }
      }

      const payload = mfaChallengeToken
        ? { action: 'verify_mfa_login', mfaChallengeToken, totpCode: normalizeTotpCodeInput(mfaCode), ...analyticsFields }
        : registering
        ? {
            action: 'register',
            fullName: registerFullName.trim(),
            phone: registerPhone.trim(),
            email: registerEmail.trim() || undefined,
            password,
            ...analyticsFields,
          }
        : { action: 'login', identifier, password, ...analyticsFields };
      const res = await fetchWithTimeout('/api/account/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json() as {
        success: boolean;
        requiresTotp?: boolean;
        mfaChallengeToken?: string;
        totpEnabled?: boolean;
        errorBn?: string;
        errorEn?: string;
        customerPublicId?: string;
        fullName?: string;
        phone?: string;
        customerPhone?: string;
        customerEmail?: string | null;
        mustChangePassword?: boolean;
        returnWindowHours?: number;
        identifier?: string;
        savedAddresses?: SavedCustomerAddress[];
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
        const resolvedPhone = data.phone || data.customerPhone || (registering ? registerPhone.trim() : identifier);
        setVerifiedPhone(data.identifier || resolvedPhone);
        setCustomerPublicId(data.customerPublicId || '');
        setMustChangePassword(Boolean(data.mustChangePassword));
        if (typeof data.returnWindowHours === 'number' && data.returnWindowHours > 0) {
          setReturnWindowHours(data.returnWindowHours);
        }
        setIsAuthenticated(true);
        setActiveTab('orders');
        notifySessionChanged();
        setTotpEnabled(Boolean(data.totpEnabled));
        setMfaChallengeToken(null);
        setMfaCode('');
        setCustomerOrders(data.orders ?? []);
        if (Array.isArray(data.savedAddresses)) {
          setSavedAddresses(data.savedAddresses.map((a) => ({ ...a, landmark: a.landmark ?? '' })));
        }
        const prof = data.deliveryProfile ?? null;
        setDeliveryProfile(prof);
        setProfName(data.fullName || prof?.customerName || registerFullName.trim());
        setProfPhone(resolvedPhone);
        setProfEmail(data.customerEmail ?? prof?.customerEmail ?? (registering ? registerEmail.trim() : ''));
        setEmailChangeInput(data.customerEmail ?? prof?.customerEmail ?? '');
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

  const handleRequestOtpReset = async () => {
    if (!otpResetIdentifier.trim()) return;
    setOtpResetBusy(true);
    setOtpResetFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request_password_reset_otp', identifier: otpResetIdentifier.trim() }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        messageBn?: string;
        errorBn?: string;
        sandboxOtpCode?: string;
      };
      if (!res.ok || !data.success) {
        setOtpResetFeedback({ type: 'error', text: data.errorBn ?? 'ওটিপি পাঠানো যায়নি।' });
      } else {
        setOtpResetSent(true);
        const sandboxHint = data.sandboxOtpCode ? ` (Sandbox OTP: ${data.sandboxOtpCode})` : '';
        setOtpResetFeedback({
          type: 'success',
          text: `${data.messageBn ?? 'ওটিপি পাঠানো হয়েছে।'}${sandboxHint}`,
        });
      }
    } catch {
      setOtpResetFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' });
    } finally {
      setOtpResetBusy(false);
    }
  };

  const handleConfirmOtpReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpResetBusy(true);
    setOtpResetFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reset_password_with_otp',
          identifier: otpResetIdentifier.trim(),
          otpCode: otpResetCode.trim(),
          newPassword: otpResetNewPassword,
        }),
      });
      const data = (await res.json()) as { success?: boolean; messageBn?: string; errorBn?: string };
      if (!res.ok || !data.success) {
        setOtpResetFeedback({ type: 'error', text: data.errorBn ?? 'পাসওয়ার্ড রিসেট করা যায়নি।' });
      } else {
        setOtpResetFeedback({ type: 'success', text: data.messageBn ?? 'পাসওয়ার্ড রিসেট সম্পন্ন হয়েছে।' });
        setOtpResetSent(false);
        setOtpResetCode('');
        setOtpResetNewPassword('');
      }
    } catch {
      setOtpResetFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' });
    } finally {
      setOtpResetBusy(false);
    }
  };

  const handleRequestEmailChangeOtp = async () => {
    if (!emailChangeInput.trim()) return;
    setEmailChangeBusy(true);
    setPersonalFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request_email_change_otp', newEmail: emailChangeInput.trim() }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        messageBn?: string;
        errorBn?: string;
        sandboxOtpCode?: string;
      };
      if (!res.ok || !data.success) {
        setPersonalFeedback({ type: 'error', text: data.errorBn ?? 'ইমেইল ওটিপি পাঠানো যায়নি।' });
      } else {
        setEmailChangeOtpSent(true);
        const hint = data.sandboxOtpCode ? ` (Sandbox OTP: ${data.sandboxOtpCode})` : '';
        setPersonalFeedback({
          type: 'success',
          text: `${data.messageBn ?? 'নতুন ইমেইলে যাচাইকরণ ওটিপি পাঠানো হয়েছে।'}${hint}`,
        });
      }
    } catch {
      setPersonalFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' });
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const handleVerifyEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailChangeBusy(true);
    setPersonalFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_email_change',
          newEmail: emailChangeInput.trim(),
          otpCode: emailChangeOtp.trim(),
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        customerEmail?: string;
        messageBn?: string;
        errorBn?: string;
      };
      if (!res.ok || !data.success) {
        setPersonalFeedback({ type: 'error', text: data.errorBn ?? 'ইমেইল যাচাই ব্যর্থ হয়েছে।' });
      } else {
        const updatedEmail = data.customerEmail || emailChangeInput.trim().toLowerCase();
        setProfEmail(updatedEmail);
        setDeliveryProfile((prev) => (prev ? { ...prev, customerEmail: updatedEmail } : prev));
        setEmailChangeOtpSent(false);
        setEmailChangeOtp('');
        setPersonalFeedback({
          type: 'success',
          text: data.messageBn ?? 'ইমেইল সফলভাবে যাচাই ও সংরক্ষণ করা হয়েছে।',
        });
      }
    } catch {
      setPersonalFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' });
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const handleRequestClaimOtp = async () => {
    setClaimBusy(true);
    setClaimFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_claim_guest_orders_otp',
          phone: claimPhone.trim() || undefined,
          orderNo: claimOrderNo.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        claimableCount?: number;
        sandboxOtpCode?: string;
        errorBn?: string;
      };
      if (!res.ok || !data.success) {
        setClaimFeedback({ type: 'error', text: data.errorBn ?? 'যুক্ত করার মতো কোনো গেস্ট অর্ডার পাওয়া যায়নি।' });
      } else {
        setClaimOtpSent(true);
        const hint = data.sandboxOtpCode ? ` (Sandbox OTP: ${data.sandboxOtpCode})` : '';
        setClaimFeedback({
          type: 'success',
          text:
            locale === 'bn'
              ? `${formatLocaleNumber(data.claimableCount ?? 1, 'bn')}টি গেস্ট অর্ডার পাওয়া গেছে। মোবাইলে পাঠানো ওটিপি দিয়ে নিশ্চিত করুন।${hint}`
              : `Found ${data.claimableCount ?? 1} guest order(s). Enter the OTP sent to verify ownership.${hint}`,
        });
      }
    } catch {
      setClaimFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' });
    } finally {
      setClaimBusy(false);
    }
  };

  const handleConfirmClaimOrders = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimBusy(true);
    setClaimFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'claim_guest_orders',
          phone: claimPhone.trim() || undefined,
          orderNo: claimOrderNo.trim() || undefined,
          otpCode: claimOtpCode.trim(),
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        claimedOrderNos?: string[];
        orders?: CustomerAccountOrder[];
        errorBn?: string;
      };
      if (!res.ok || !data.success) {
        setClaimFeedback({ type: 'error', text: data.errorBn ?? 'ওটিপি যাচাই ব্যর্থ হয়েছে।' });
      } else {
        if (Array.isArray(data.orders)) setCustomerOrders(data.orders);
        setClaimOtpSent(false);
        setClaimOtpCode('');
        setClaimOrderNo('');
        setClaimFeedback({
          type: 'success',
          text:
            locale === 'bn'
              ? `${(data.claimedOrderNos ?? []).join(', ')} সফলভাবে আপনার অ্যাকাউন্টে যুক্ত হয়েছে।`
              : `Linked ${(data.claimedOrderNos ?? []).join(', ')} to your account.`,
        });
      }
    } catch {
      setClaimFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' });
    } finally {
      setClaimBusy(false);
    }
  };

  const handleSubmitReturnRequest = async (ord: PublicOrderTrackingDTO) => {
    setReturnFeedback(null);
    setReturnSubmitting(true);
    try {
      const selectedItems = Object.entries(returnSelectedItems)
        .filter(([, qty]) => qty > 0)
        .map(([variantId, quantity]) => ({ variantId, quantity }));
      const evidenceImageUrls = returnEvidenceText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s))
        .slice(0, 5);
      const res = await fetch('/api/orders/return-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNo: ord.orderNo,
          secureTrackingToken: ord.secureTrackingToken,
          reasonCode: returnReasonCode,
          detailsBn: returnDetailsBn,
          ...(selectedItems.length > 0 ? { selectedItems } : {}),
          ...(evidenceImageUrls.length > 0 ? { evidenceImageUrls } : {}),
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
        setReturnSelectedItems({});
        setReturnEvidenceText('');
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

  const handleSubmitInlineReview = async (
    orderNo: string,
    productId: string,
    targetKey: string,
  ) => {
    if (reviewComment.trim().length < 5) {
      setReviewFeedback({
        key: targetKey,
        type: 'error',
        text: locale === 'bn' ? 'মন্তব্য কমপক্ষে ৫ অক্ষরের হতে হবে।' : 'Comment must be at least 5 characters.',
      });
      return;
    }
    setReviewSubmitting(true);
    setReviewFeedback(null);
    try {
      const evidenceImageUrls = reviewEvidenceText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s))
        .slice(0, 5);
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_review',
          productId,
          orderNo,
          rating: reviewRating,
          comment: reviewComment.trim(),
          ...(evidenceImageUrls.length > 0 ? { evidenceImageUrls } : {}),
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; messageBn?: string };
      if (!res.ok || !data.success) {
        setReviewFeedback({
          key: targetKey,
          type: 'error',
          text: data.errorBn ?? 'রিভিউ জমা দেওয়া যায়নি।',
        });
      } else {
        setReviewFeedback({
          key: targetKey,
          type: 'success',
          text: data.messageBn ?? (locale === 'bn' ? 'আপনার যাচাইকৃত রিভিউ সফলভাবে জমা হয়েছে!' : 'Your verified review has been submitted!'),
        });
        setReviewComment('');
        setReviewEvidenceText('');
        setReviewTargetKey(null);
      }
    } catch {
      setReviewFeedback({
        key: targetKey,
        type: 'error',
        text: 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।',
      });
    } finally {
      setReviewSubmitting(false);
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
      setReorderNotice(
        locale === 'bn'
          ? 'পণ্যগুলো আপনার কার্টে যুক্ত করা হয়েছে।'
          : 'Items have been added to your cart.',
      );
      window.setTimeout(() => setReorderNotice(null), 3500);
    } else {
      setReorderNotice(
        locale === 'bn'
          ? 'এই অর্ডারের পণ্যগুলো বর্তমানে স্টকে নেই।'
          : 'Items from this order are currently out of stock.',
      );
    }
  };

  // Full name and primary mobile are admin-governed immutable identity fields;
  // email changes use OTP verification via handleRequestEmailChangeOtp / handleVerifyEmailChange.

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
        savedAddresses?: SavedCustomerAddress[];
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
        if (Array.isArray(data.savedAddresses)) {
          setSavedAddresses(data.savedAddresses.map((a) => ({ ...a, landmark: a.landmark ?? '' })));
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

  const resetAddressForm = () => {
    setEditingAddressId(null);
    setAddrType('home');
    setAddrLabel('');
    setAddrRecipientName('');
    setAddrDeliveryPhone('');
    setAddrIsDefault(false);
    setAddrDivisionId(6);
    setAddrDistrictId(47);
    setAddrUpazilaId(365);
    setAddrLocalityArea('Dhanmondi');
    setAddrPostOffice('Jigatola TSO');
    setAddrPostCode('1209');
    setAddrStreet('');
    setAddrLandmark('');
  };

  const openEditAddress = (addr: SavedCustomerAddress) => {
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
    setEditingAddressId(addr.id);
    setAddrType(addr.addressType ?? 'home');
    setAddrLabel(addr.label ?? '');
    setAddrRecipientName(addr.isDefault ? '' : addr.recipientName ?? '');
    setAddrDeliveryPhone(addr.isDefault ? '' : addr.deliveryPhone ?? '');
    setAddrIsDefault(Boolean(addr.isDefault));
    setAddrDivisionId(
      addr.divisionId ?? getDivisionForDistrict(addr.districtId)?.id ?? dirDefaults.divisionId,
    );
    setAddrDistrictId(addr.districtId);
    setAddrUpazilaId(addr.upazilaId);
    setAddrLocalityArea(extractedArea || dirDefaults.area);
    setAddrPostOffice(addr.postOffice || dirDefaults.postOffice);
    setAddrPostCode(addr.postCode || dirDefaults.postCode);
    setAddrStreet(addr.streetAddress ?? '');
    setAddrLandmark(addr.landmark ?? '');
    setAddrFeedback(null);
    setIsAddAddressOpen(true);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addrStreet.trim().length < 6) {
      setAddrFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'বিস্তারিত ঠিকানা কমপক্ষে ৬ অক্ষরের হতে হবে।'
            : 'Street address must be at least 6 characters.',
      });
      return;
    }
    const willBeDefault = addrIsDefault || savedAddresses.length === 0;
    setAddrSaving(true);
    setAddrFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_address',
          ...(editingAddressId ? { id: editingAddressId } : {}),
          addressType: addrType,
          label: addrLabel.trim() || (addrType === 'office' ? 'অফিস' : addrType === 'business' ? 'ব্যবসা' : 'বাসা'),
          recipientName: willBeDefault ? undefined : addrRecipientName.trim() || undefined,
          deliveryPhone: willBeDefault ? undefined : addrDeliveryPhone.trim() || undefined,
          divisionId: addrDivisionId,
          districtId: addrDistrictId,
          upazilaId: addrUpazilaId,
          postOffice: addrPostOffice.trim() || undefined,
          postCode: addrPostCode.trim() || addrCourier.postCode,
          recipientCity: addrCourier.recipientCity,
          recipientZone: addrCourier.recipientZone,
          recipientArea: addrCourier.recipientArea,
          streetAddress: addrStreet.trim(),
          landmark: addrLandmark.trim(),
          isDefault: willBeDefault,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        savedAddresses?: SavedCustomerAddress[];
        deliveryProfile?: typeof deliveryProfile;
      };
      if (!res.ok || !data.success) {
        setAddrFeedback({
          type: 'error',
          text: data.errorBn ?? (locale === 'bn' ? 'ঠিকানা সংরক্ষণ করা যায়নি।' : 'Could not save address.'),
        });
      } else {
        if (Array.isArray(data.savedAddresses)) {
          setSavedAddresses(data.savedAddresses.map((a) => ({ ...a, landmark: a.landmark ?? '' })));
        }
        if (data.deliveryProfile) setDeliveryProfile(data.deliveryProfile);
        const wasEditing = Boolean(editingAddressId);
        resetAddressForm();
        setIsAddAddressOpen(false);
        setAddrFeedback({
          type: 'success',
          text: wasEditing
            ? locale === 'bn'
              ? 'ঠিকানাটি সফলভাবে আপডেট করা হয়েছে।'
              : 'Address updated successfully.'
            : locale === 'bn'
              ? 'নতুন ঠিকানা আপনার অ্যাকাউন্টে সংরক্ষিত হয়েছে।'
              : 'Address saved to your account.',
        });
      }
    } catch {
      setAddrFeedback({ type: 'error', text: locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.' });
    } finally {
      setAddrSaving(false);
    }
  };

  const handlePromoteAddressToDefault = async (addr: SavedCustomerAddress) => {
    setAddrFeedback(null);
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
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_address',
          id: addr.id,
          addressType: addr.addressType ?? 'home',
          label: addr.label,
          recipientName: addr.recipientName,
          deliveryPhone: addr.deliveryPhone,
          divisionId: addr.divisionId ?? dirDefaults.divisionId,
          districtId: addr.districtId,
          upazilaId: addr.upazilaId,
          postCode: addr.postCode || dirDefaults.postCode,
          postOffice: addr.postOffice || dirDefaults.postOffice,
          recipientCity: addr.recipientCity,
          recipientZone: addr.recipientZone,
          recipientArea: addr.recipientArea,
          streetAddress: addr.streetAddress,
          landmark: addr.landmark,
          isDefault: true,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        savedAddresses?: SavedCustomerAddress[];
        deliveryProfile?: typeof deliveryProfile;
      };
      if (res.ok && data.success) {
        if (Array.isArray(data.savedAddresses)) {
          setSavedAddresses(data.savedAddresses.map((a) => ({ ...a, landmark: a.landmark ?? '' })));
        }
        if (data.deliveryProfile) setDeliveryProfile(data.deliveryProfile);
        setProfileFeedback({
          type: 'success',
          text:
            locale === 'bn'
              ? 'ঠিকানাটি ডিফল্ট ডেলিভারি ঠিকানা হিসেবে সেট করা হয়েছে।'
              : 'Address set as your default delivery address.',
        });
      }
    } catch {
      // Fall back to form prefill
    }
  };

  const handleRemoveAddress = async (id: string) => {
    setAddrFeedback(null);
    try {
      const res = await fetch('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_address', addressId: id }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        savedAddresses?: SavedCustomerAddress[];
        deliveryProfile?: typeof deliveryProfile;
      };
      if (res.ok && data.success) {
        if (Array.isArray(data.savedAddresses)) {
          setSavedAddresses(data.savedAddresses.map((a) => ({ ...a, landmark: a.landmark ?? '' })));
        } else {
          setSavedAddresses((prev) => prev.filter((a) => a.id !== id));
        }
        if (data.deliveryProfile !== undefined) setDeliveryProfile(data.deliveryProfile);
      } else {
        setAddrFeedback({
          type: 'error',
          text: data.errorBn ?? (locale === 'bn' ? 'ঠিকানা মুছে ফেলা যায়নি।' : 'Could not delete address.'),
        });
      }
    } catch {
      setAddrFeedback({ type: 'error', text: locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.' });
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
    <StorefrontShell siteSettings={siteSettings} categories={categories}>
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

              <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-ink/80 mb-1">
                {locale === 'bn' ? 'গ্রাহক প্রোফাইল' : 'Customer Profile'}
              </span>

              <h1 className="font-display text-xl sm:text-[1.85rem] font-semibold leading-tight text-ink mb-2 break-words">
                {displayName || (locale === 'bn' ? 'আমার অ্যাকাউন্ট' : 'My Account')}
              </h1>

              {/* Clean Status & Auth Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 sm:pb-4 border-b border-border text-xs">
                <span
                  className={`font-mono text-[11px] uppercase tracking-[0.06em] inline-flex items-center gap-1.5 ${
                    isAuthenticated ? 'text-success' : 'text-ink/80'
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

                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={authLoading}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--store-terracotta)]/45 px-3 font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--store-terracotta)] transition-colors hover:border-[var(--store-terracotta)] hover:bg-[var(--store-terracotta)] hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    {locale === 'bn' ? 'লগ আউট' : 'Log out'}
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 w-full sm:w-auto pt-1 sm:pt-0">
                    <button
                      type="button"
                      onClick={() => openAuthModal({ mode: 'login' })}
                      className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center rounded-lg bg-accent px-3 font-mono text-[11px] uppercase tracking-[0.08em] text-white hover:opacity-90 cursor-pointer"
                    >
                      {locale === 'bn' ? 'সাইন ইন' : 'Sign in'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openAuthModal({ mode: 'register' })}
                      className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center rounded-lg border border-border bg-white px-3 font-mono text-[11px] uppercase tracking-[0.08em] text-ink hover:border-accent cursor-pointer"
                    >
                      {locale === 'bn' ? 'সাইন আপ' : 'Sign up'}
                    </button>
                  </div>
                )}
              </div>

              {/* Clean Contact Summary (ID, Mobile, Email — no repeated address clutter) */}
              <div className="mt-4 space-y-2.5 text-xs text-ink/85">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink/80 shrink-0">
                    {locale === 'bn' ? 'গ্রাহক আইডি' : 'Customer ID'}
                  </span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] font-bold text-accent truncate">
                      {customerPublicId || verifiedPhone || '—'}
                    </span>
                    {(customerPublicId || verifiedPhone) && (
                      <button
                        type="button"
                        onClick={handleCopyUserId}
                        aria-label={
                          locale === 'bn'
                            ? 'গ্রাহক আইডি কপি করুন'
                            : 'Copy customer ID'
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
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-ink/80 mt-1.5">
                    {locale === 'bn' ? 'অর্ডার' : 'Orders'}
                  </span>
                </div>

                <div className="text-center p-2 rounded-lg bg-bg border border-border/70">
                  <span className="block font-display text-xl sm:text-2xl font-semibold text-ink tabular-nums leading-none">
                    {formatPaddedStat(wishlistedProducts.length)}
                  </span>
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-ink/80 mt-1.5">
                    {locale === 'bn' ? 'উইশলিস্ট' : 'Wishlist'}
                  </span>
                </div>

                <div className="text-center p-2 rounded-lg bg-bg border border-border/70">
                  <span className="block font-display text-xl sm:text-2xl font-semibold text-ink tabular-nums leading-none">
                    {isAuthenticated ? formatPaddedStat(savedAddresses.length) : '—'}
                  </span>
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-ink/80 mt-1.5">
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
                    : 'opacity-80 hover:opacity-100 text-ink'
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
                    : 'opacity-80 hover:opacity-100 text-ink'
                }`}
              >
                {isAuthenticated
                  ? locale === 'bn'
                    ? `হিস্ট্রি (${formatLocaleNumber(customerOrders.length, locale)})`
                    : `History (${customerOrders.length})`
                  : locale === 'bn'
                  ? 'হিস্ট্রি'
                  : 'History'}
              </button>

              <button
                type="button"
                onClick={() => selectAccountTab('addresses')}
                aria-current={activeTab === 'addresses' ? 'page' : undefined}
                className={`min-h-[44px] inline-flex items-center shrink-0 py-2.5 bg-transparent border-0 font-mono text-xs uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer relative transition-opacity ${
                  activeTab === 'addresses'
                    ? 'opacity-100 text-ink after:content-[""] after:absolute after:bottom-0 after:left-0 after:w-full after:h-[2px] after:bg-accent'
                    : 'opacity-80 hover:opacity-100 text-ink'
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
                    : 'opacity-80 hover:opacity-100 text-ink'
                }`}
              >
                {wishlistedProducts.length > 0
                  ? `${dict.common.wishlist} (${formatLocaleNumber(wishlistedProducts.length, locale)})`
                  : dict.common.wishlist}
              </button>
            </nav>

            {isAuthenticated && mustChangePassword && (
              <div
                role="alert"
                className="rounded-xl border border-[#B45309]/45 bg-[#FEF3C7]/60 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-ink"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="font-medium leading-relaxed">
                    {locale === 'bn'
                      ? 'আপনার অ্যাকাউন্টে অস্থায়ী পাসওয়ার্ড সেট করা আছে। নিরাপত্তার জন্য এখনই নতুন ব্যক্তিগত পাসওয়ার্ড সেট করুন।'
                      : 'Your account is using a temporary password. Please update your password now for security.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('addresses');
                    window.setTimeout(() => {
                      document.getElementById('customer-2fa-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 80);
                  }}
                  className="min-h-[44px] px-4 rounded-lg bg-accent text-white font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {locale === 'bn' ? 'এখনই পাসওয়ার্ড পরিবর্তন করুন' : 'Change Password Now'}
                </button>
              </div>
            )}

            {/* 3. Tab Panel 1: Order Status Lookup (Direct list for Signed-In Members; Lookup for Guests) */}
            {activeTab === 'tracking' && (
              <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-5 sm:space-y-6">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="font-display text-2xl sm:text-[1.75rem] font-semibold text-ink">
                    {locale === 'bn' ? 'অর্ডারের অবস্থা দেখুন' : 'Check Order Status'}
                  </h2>
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink/55">
                    {isAuthenticated
                      ? locale === 'bn' ? 'সরাসরি মেম্বার ট্র্যাকিং' : 'Direct Member Tracking'
                      : locale === 'bn' ? 'গেস্ট ও মেম্বার ট্র্যাকিং' : 'Guest & Member Lookup'}
                  </span>
                </div>

                {/* Signed-in Member Direct Order Tracking — No phone/order verification needed */}
                {isAuthenticated && verifiedPhone && (
                  <div className="space-y-3">
                    {customerOrders.length === 0 ? (
                      <div className="p-5 rounded-xl border border-border bg-surface/60 text-sm text-ink/75">
                        {locale === 'bn'
                          ? 'আপনার অ্যাকাউন্টে এখনও কোনো অর্ডার নেই। নিচ থেকে চাইলে যেকোনো গেস্ট অর্ডারও খুঁজে দেখতে পারেন।'
                          : 'No orders in your account yet. You can still look up a guest order below.'}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-xs text-muted">
                          {locale === 'bn'
                            ? 'আপনার অ্যাকাউন্টের অর্ডারগুলোর বর্তমান অবস্থা নিচে সরাসরি দেখানো হচ্ছে — কোনো অতিরিক্ত নম্বর যাচাই ছাড়াই বিস্তারিত টাইমলাইন দেখতে পারবেন।'
                            : 'Live status of your account orders — open any order timeline directly without extra phone verification.'}
                        </p>
                        <div className="divide-y divide-border rounded-xl border border-border bg-surface/40 overflow-hidden">
                          {customerOrders.slice(0, 10).map((ord) => {
                            const meta = getAccountOrderStatusMeta(ord.status, locale);
                            const StatusIcon = meta.Icon;
                            return (
                              <div
                                key={ord.orderNo}
                                className="p-4 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-surface/40 transition-colors"
                              >
                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-sm font-bold text-ink">{ord.orderNo}</span>
                                    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${meta.toneClass}`}>
                                      <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>{meta.label}</span>
                                    </span>
                                  </div>
                                  <p className="text-xs text-muted">
                                    {formatLocaleDateTime(ord.createdAt, locale)} · {formatPoishaToBdt(ord.totalPayablePoisha, locale)}
                                    {ord.trackingCode ? ` · ${locale === 'bn' ? 'কুরিয়ার:' : 'Courier:'} ${ord.trackingCode}` : ''}
                                  </p>
                                </div>
                                <Link
                                  href={`/order-tracking/${encodeURIComponent(ord.secureTrackingToken || ord.orderNo)}`}
                                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white hover:opacity-90 shrink-0"
                                >
                                  <span>{locale === 'bn' ? 'বিস্তারিত ট্র্যাক করুন' : 'Track Timeline'}</span>
                                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                </Link>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => setGuestLookupOpen((prev) => !prev)}
                        aria-expanded={guestLookupOpen}
                        className="inline-flex min-h-[40px] items-center gap-2 text-xs font-semibold text-accent hover:underline cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {guestLookupOpen
                            ? locale === 'bn' ? 'অন্য অর্ডার অনুসন্ধান বন্ধ করুন' : 'Hide external order lookup'
                            : locale === 'bn' ? 'অন্য কোনো গেস্ট অর্ডার বা টোকেন দিয়ে খুঁজুন' : 'Look up another guest order or token'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {(!isAuthenticated || guestLookupOpen) && (
                  <>
                    <p className="text-sm text-ink/70 max-w-2xl">
                      {locale === 'bn'
                        ? 'লগইন ছাড়াই অর্ডার নম্বর ও অর্ডারের মোবাইল নম্বর দিয়ে অথবা সিকিউর ট্র্যাকিং টোকেন (trk_...) দিয়ে অর্ডারের বর্তমান অবস্থা দেখতে পারবেন।'
                        : 'Check any order status without signing in using your Order Number + Phone Number, or a secure tracking token (trk_...).'}
                    </p>

                    {/* Primary Lookup: Order Number + Phone Number */}
                    <form
                      onSubmit={handleGuestOrderStatusLookup}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end pt-1"
                    >
                      <div className="space-y-1.5">
                        <label htmlFor="guest-lookup-order" className={editorialFieldLabel}>
                          {locale === 'bn' ? 'অর্ডার নম্বর (বা trk_ টোকেন) *' : 'Order Number (or trk_ token) *'}
                        </label>
                        <input
                          id="guest-lookup-order"
                          type="text"
                          value={guestLookupOrderNo}
                          onChange={(e) => setGuestLookupOrderNo(e.target.value)}
                          placeholder="PB-2026-..."
                          required
                          className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="guest-lookup-phone" className={editorialFieldLabel}>
                          {locale === 'bn' ? 'অর্ডারের মোবাইল নম্বর (১১ ডিজিট)' : 'Order Mobile Number (11 digits)'}
                        </label>
                        <input
                          id="guest-lookup-phone"
                          type="tel"
                          inputMode="tel"
                          value={guestLookupPhone}
                          onChange={(e) => setGuestLookupPhone(e.target.value)}
                          placeholder="017XXXXXXXX"
                          className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                        />
                      </div>
                      <button type="submit" disabled={guestLookupLoading} className={primaryEditorialBtn}>
                        <span>
                          {guestLookupLoading
                            ? locale === 'bn' ? 'খোঁজা হচ্ছে…' : 'Checking…'
                            : locale === 'bn' ? 'স্ট্যাটাস দেখুন' : 'Check Status'}
                        </span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </form>

                    {guestLookupError && (
                      <p role="alert" className="text-xs font-medium text-danger p-3.5 rounded-lg border border-danger/30 bg-surface">
                        {guestLookupError}
                      </p>
                    )}

                    {guestLookupResult && (() => {
                      const meta = getAccountOrderStatusMeta(guestLookupResult.status, locale);
                      const StatusIcon = meta.Icon;
                      return (
                        <div className="rounded-xl border border-accent/35 bg-surface/65 p-4 sm:p-5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-bold text-ink">{guestLookupResult.orderNo}</span>
                                {guestLookupResult.invoiceNo && (
                                  <span className="font-mono text-[11px] text-muted">({guestLookupResult.invoiceNo})</span>
                                )}
                              </div>
                              <p className="text-xs text-muted">
                                {formatLocaleDateTime(guestLookupResult.createdAt, locale)} · {guestLookupResult.upazilaNameBn}, {guestLookupResult.districtNameBn}
                              </p>
                            </div>
                            <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${meta.toneClass}`}>
                              <StatusIcon className="w-4 h-4" aria-hidden="true" />
                              <span>{meta.label}</span>
                            </span>
                          </div>

                          <div className="divide-y divide-border/60 border-y border-border/60 py-1 text-xs">
                            {guestLookupResult.items.map((it, idx) => (
                              <div key={`${it.publicSku}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                                <span className="text-ink font-medium truncate">
                                  {localizedField(it, 'productNameBn', locale)} ({localizedField(it, 'variantTitleBn', locale)}) × {formatLocaleNumber(it.quantity, locale)}
                                </span>
                                <span className="font-mono font-semibold text-ink tabular-nums shrink-0">
                                  {formatPoishaToBdt(it.lineSubtotalPoisha, locale)}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                            <span className="font-semibold text-ink tabular-nums">
                              {locale === 'bn' ? 'মোট প্রদেয়:' : 'Total:'} {formatPoishaToBdt(guestLookupResult.totalPayablePoisha, locale)}
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/order-tracking/${encodeURIComponent(guestLookupResult.secureTrackingToken || guestLookupResult.orderNo)}`}
                                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-border bg-white px-3.5 font-semibold text-ink hover:border-accent"
                              >
                                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{locale === 'bn' ? 'বিস্তারিত টাইমলাইন' : 'Full Timeline'}</span>
                              </Link>
                              {!isAuthenticated && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    openAuthModal({
                                      mode: 'login',
                                      targetTab: 'orders',
                                      onSuccess: () => {
                                        setClaimOrderNo(guestLookupResult.orderNo);
                                        setClaimPhone(guestLookupPhone.trim());
                                        setClaimPanelOpen(true);
                                        setActiveTab('orders');
                                      },
                                    });
                                  }}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-accent px-3.5 font-semibold text-white hover:opacity-90 cursor-pointer"
                                >
                                  <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{locale === 'bn' ? 'অ্যাকাউন্টে যুক্ত করুন' : 'Save to Account'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Direct Tracking Token Jump */}
                    <form
                      onSubmit={handleTrackOrder}
                      className="pt-4 border-t border-border grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end"
                    >
                      <div className="space-y-1.5">
                        <label htmlFor="order-lookup-input" className={editorialFieldLabel}>
                          {locale === 'bn'
                            ? 'অথবা সরাসরি সিকিউর ট্র্যাকিং টোকেন দিয়ে খুলুন'
                            : 'Or open directly with a Secure Tracking Token'}
                        </label>
                        <input
                          id="order-lookup-input"
                          type="text"
                          value={orderLookupNo}
                          onChange={(e) => setOrderLookupNo(e.target.value)}
                          placeholder="trk_..."
                          aria-label={locale === 'bn' ? 'ট্র্যাকিং টোকেন' : 'Tracking token'}
                          className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                        />
                      </div>
                      <button type="submit" className={outlineEditorialBtn}>
                        <span>{locale === 'bn' ? 'ট্র্যাকিং পেজ খুলুন' : 'Open Tracking Page'}</span>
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
                  </>
                )}
              </section>
            )}

            {/* 4. Tab Panel 2: Account Order History & Auth */}
            {activeTab === 'orders' && (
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
                                onChange={(e) => setMfaCode(normalizeTotpCodeInput(e.target.value))}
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
                            {registering ? (
                              <>
                                <div className="space-y-1.5">
                                  <label htmlFor="account-register-fullname" className={editorialFieldLabel}>
                                    {locale === 'bn' ? 'পূর্ণ নাম *' : 'Full Name *'}
                                  </label>
                                  <input
                                    id="account-register-fullname"
                                    type="text"
                                    value={registerFullName}
                                    onChange={(e) => setRegisterFullName(e.target.value)}
                                    minLength={2}
                                    maxLength={120}
                                    autoComplete="name"
                                    placeholder={locale === 'bn' ? 'যেমন: রফিকুল ইসলাম' : 'e.g. Rafiqul Islam'}
                                    required
                                    className={`${editorialInputClass} text-base sm:text-sm`}
                                  />
                                </div>

                                <div className="space-y-1.5">
                                  <label htmlFor="account-register-phone" className={editorialFieldLabel}>
                                    {locale === 'bn' ? 'প্রাইমারি মোবাইল নম্বর (১১ ডিজিট) *' : 'Primary Mobile Number (11 digits) *'}
                                  </label>
                                  <input
                                    id="account-register-phone"
                                    type="tel"
                                    inputMode="tel"
                                    value={registerPhone}
                                    onChange={(e) => setRegisterPhone(e.target.value)}
                                    autoComplete="tel"
                                    placeholder="017XXXXXXXX"
                                    required
                                    className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                                  />
                                </div>

                                <div className="space-y-1.5">
                                  <label htmlFor="account-register-email" className={editorialFieldLabel}>
                                    {locale === 'bn' ? 'ইমেইল ঠিকানা (ঐচ্ছিক)' : 'Email Address (Optional)'}
                                  </label>
                                  <input
                                    id="account-register-email"
                                    type="email"
                                    inputMode="email"
                                    value={registerEmail}
                                    onChange={(e) => setRegisterEmail(e.target.value)}
                                    autoComplete="email"
                                    placeholder="name@example.com"
                                    className={`${editorialInputClass} text-base sm:text-sm`}
                                  />
                                </div>
                              </>
                            ) : (
                              <div className="space-y-1.5">
                                <label htmlFor="account-login-identifier" className={editorialFieldLabel}>
                                  {locale === 'bn' ? 'মোবাইল নম্বর অথবা ইমেইল *' : 'Mobile Number or Email *'}
                                </label>
                                <input
                                  id="account-login-identifier"
                                  type="text"
                                  value={loginPhone}
                                  onChange={(e) => setLoginPhone(e.target.value)}
                                  autoComplete="username"
                                  placeholder="017XXXXXXXX / name@example.com"
                                  required
                                  className={`${editorialInputClass} text-base sm:text-sm`}
                                />
                              </div>
                            )}

                            <div className="space-y-1.5">
                              <label htmlFor="account-login-password" className={editorialFieldLabel}>
                                {locale === 'bn' ? 'পাসওয়ার্ড *' : 'Password *'}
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
                                  className={`${editorialInputClass} pr-12 text-base sm:text-sm`}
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
                                    ? 'পাসওয়ার্ড অন্তত ১০ অক্ষরের (অক্ষর + সংখ্যা) হতে হবে।'
                                    : 'Use at least 10 characters (letters + digits) for your password.'}
                                </p>
                              )}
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
                        <div className="mt-4 space-y-3 max-w-md">
                          <div className="rounded-xl border border-border bg-surface/60 p-3.5 space-y-3">
                            <button
                              type="button"
                              onClick={() => {
                                setOtpResetOpen((v) => !v);
                                setOtpResetFeedback(null);
                              }}
                              aria-expanded={otpResetOpen}
                              className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left text-xs font-semibold text-ink hover:text-accent cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-2">
                                <KeyRound className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                                <span>
                                  {locale === 'bn'
                                    ? 'মোবাইল / ইমেইল ওটিপি দিয়ে পাসওয়ার্ড রিসেট'
                                    : 'Reset password via SMS / Email OTP'}
                                </span>
                              </span>
                              <span className="font-mono text-[10px] uppercase text-muted">
                                {otpResetOpen ? (locale === 'bn' ? 'বন্ধ' : 'Hide') : (locale === 'bn' ? 'খুলুন' : 'Open')}
                              </span>
                            </button>

                            {otpResetOpen && (
                              <form onSubmit={handleConfirmOtpReset} className="space-y-3 pt-2 border-t border-border">
                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={otpResetIdentifier}
                                    onChange={(e) => setOtpResetIdentifier(e.target.value)}
                                    placeholder={locale === 'bn' ? 'মোবাইল (017...) বা ইমেইল' : 'Mobile (017...) or Email'}
                                    required
                                    className={`${editorialInputClass} flex-1 text-base sm:text-sm`}
                                  />
                                  <button
                                    type="button"
                                    disabled={otpResetBusy || !otpResetIdentifier.trim()}
                                    onClick={() => void handleRequestOtpReset()}
                                    className="min-h-[44px] px-4 rounded-lg border border-accent text-accent hover:bg-accent hover:text-white text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                                  >
                                    {locale === 'bn' ? 'ওটিপি পাঠান' : 'Send OTP'}
                                  </button>
                                </div>

                                {otpResetSent && (
                                  <div className="space-y-2.5">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={otpResetCode}
                                      onChange={(e) => setOtpResetCode(e.target.value)}
                                      placeholder={locale === 'bn' ? '৬ সংখ্যার ওটিপি কোড' : '6-digit OTP code'}
                                      required
                                      className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                                    />
                                    <input
                                      type="password"
                                      value={otpResetNewPassword}
                                      onChange={(e) => setOtpResetNewPassword(e.target.value)}
                                      minLength={10}
                                      placeholder={locale === 'bn' ? 'নতুন পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর)' : 'New password (min 10 chars)'}
                                      required
                                      className={`${editorialInputClass} text-base sm:text-sm`}
                                    />
                                    <button
                                      type="submit"
                                      disabled={otpResetBusy}
                                      className={`${primaryEditorialBtn} w-full`}
                                    >
                                      {locale === 'bn' ? 'নতুন পাসওয়ার্ড সেট করুন' : 'Set New Password'}
                                    </button>
                                  </div>
                                )}

                                {otpResetFeedback && (
                                  <p
                                    role={otpResetFeedback.type === 'success' ? 'status' : 'alert'}
                                    className={`text-xs font-medium p-2.5 rounded-lg border ${
                                      otpResetFeedback.type === 'success'
                                        ? 'text-success border-success/35 bg-white'
                                        : 'text-danger border-danger/35 bg-white'
                                    }`}
                                  >
                                    {otpResetFeedback.text}
                                  </p>
                                )}
                              </form>
                            )}
                          </div>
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

                    const catalogBySku = new Map<
                      string,
                      { slug: string; imageUrl: string | null; productId: string; variantId: string }
                    >();
                    for (const prod of products) {
                      for (const variant of prod.variants) {
                        catalogBySku.set(variant.publicSku, {
                          slug: prod.slug,
                          imageUrl: variant.imageUrl ?? prod.images[0] ?? null,
                          productId: prod.productId,
                          variantId: variant.variantId,
                        });
                      }
                    }

                    return (
                      <div className="space-y-5">
                        {/* OTP-Verified Guest Order Claiming Panel */}
                        <div className="rounded-xl border border-border bg-surface/65 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Link2 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                              <span className="text-xs font-bold text-ink">
                                {locale === 'bn'
                                  ? 'আগের গেস্ট অর্ডার অ্যাকাউন্টে যুক্ত করুন (OTP যাচাই)'
                                  : 'Link Previous Guest Orders (OTP Verified)'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setClaimPanelOpen((v) => !v);
                                setClaimFeedback(null);
                              }}
                              aria-expanded={claimPanelOpen}
                              className="min-h-[36px] px-3 rounded-lg border border-border bg-white text-xs font-semibold text-ink hover:border-accent cursor-pointer"
                            >
                              {claimPanelOpen
                                ? locale === 'bn' ? 'বন্ধ করুন' : 'Hide'
                                : locale === 'bn' ? 'অর্ডার যুক্ত করুন' : 'Claim Orders'}
                            </button>
                          </div>

                          {claimPanelOpen && (
                            <form onSubmit={handleConfirmClaimOrders} className="space-y-3 pt-2 border-t border-border">
                              <p className="text-xs text-muted">
                                {locale === 'bn'
                                  ? 'গেস্ট হিসেবে করা অর্ডারটি আপনার অ্যাকাউন্টে আনতে অর্ডার নম্বর (ঐচ্ছিক) ও অর্ডারের মোবাইল নম্বর দিয়ে ওটিপি যাচাই করুন।'
                                  : 'Verify via OTP using the guest order mobile number (and optional order number) to link guest orders to your account.'}
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                                <input
                                  type="text"
                                  value={claimOrderNo}
                                  onChange={(e) => setClaimOrderNo(e.target.value)}
                                  placeholder={locale === 'bn' ? 'অর্ডার নম্বর (ঐচ্ছিক, যেমন PB-...)' : 'Order No (optional)'}
                                  className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                                />
                                <input
                                  type="tel"
                                  inputMode="tel"
                                  value={claimPhone}
                                  onChange={(e) => setClaimPhone(e.target.value)}
                                  placeholder={profPhone || '017XXXXXXXX'}
                                  className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                                />
                                <button
                                  type="button"
                                  disabled={claimBusy}
                                  onClick={() => void handleRequestClaimOtp()}
                                  className="min-h-[44px] px-4 rounded-lg border border-accent bg-white text-accent hover:bg-accent hover:text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50 cursor-pointer"
                                >
                                  {claimBusy
                                    ? locale === 'bn' ? 'খোঁজা হচ্ছে…' : 'Checking…'
                                    : locale === 'bn' ? 'ওটিপি পাঠান' : 'Send OTP'}
                                </button>
                              </div>

                              {claimOtpSent && (
                                <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={claimOtpCode}
                                    onChange={(e) => setClaimOtpCode(e.target.value)}
                                    placeholder={locale === 'bn' ? '৬ সংখ্যার ওটিপি কোড দিন' : 'Enter 6-digit OTP'}
                                    required
                                    className={`${editorialInputClass} sm:max-w-[220px] font-mono text-base sm:text-sm`}
                                  />
                                  <button type="submit" disabled={claimBusy} className={primaryEditorialBtn}>
                                    {locale === 'bn' ? 'যাচাই করে যুক্ত করুন' : 'Verify & Link'}
                                  </button>
                                </div>
                              )}

                              {claimFeedback && (
                                <p
                                  role={claimFeedback.type === 'success' ? 'status' : 'alert'}
                                  className={`text-xs font-medium p-3 rounded-lg border ${
                                    claimFeedback.type === 'success'
                                      ? 'text-success border-success/35 bg-white'
                                      : 'text-danger border-danger/35 bg-white'
                                  }`}
                                >
                                  {claimFeedback.text}
                                </p>
                              )}
                            </form>
                          )}
                        </div>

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
                                className={`text-xs font-medium p-3.5 rounded-lg border bg-surface ${
                                  reorderNotice.includes('কার্টে') || reorderNotice.toLowerCase().includes('added')
                                    ? 'text-success border-success/35'
                                    : 'text-[#B45309] border-[#B45309]/30'
                                }`}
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
                                            {ord.invoiceNo && (
                                              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-border text-ink/75">
                                                {ord.invoiceNo}
                                              </span>
                                            )}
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
                                            {ord.deliveredAt && (
                                              <>
                                                <span className="text-ink/25" aria-hidden="true">·</span>
                                                <span className="text-[#15803D]">
                                                  {locale === 'bn' ? 'ডেলিভারি:' : 'Delivered:'} {formatLocaleDateTime(ord.deliveredAt, locale)}
                                                </span>
                                              </>
                                            )}
                                            {ord.recipientPhoneMasked && ord.recipientPhoneMasked !== ord.customerPhoneMasked && (
                                              <>
                                                <span className="text-ink/25" aria-hidden="true">·</span>
                                                <span className="font-mono">
                                                  {locale === 'bn' ? 'প্রাপক:' : 'Recipient:'} {ord.recipientPhoneMasked}
                                                </span>
                                              </>
                                            )}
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

                                      {/* Itemized Lines (with per-item status & inline verified review) */}
                                      <div className="divide-y divide-border/60 px-4 sm:px-6">
                                        {ord.items.map((item, idx) => {
                                          const catalogHit = catalogBySku.get(item.publicSku);
                                          const itemName = localizedField(item, 'productNameBn', locale);
                                          const variantName = localizedField(item, 'variantTitleBn', locale);
                                          const resolvedProductId = item.productId || catalogHit?.productId || '';
                                          const itemReviewKey = `${ord.orderNo}:${resolvedProductId || item.publicSku}`;
                                          const itemStatusMeta = item.itemStatus
                                            ? getAccountOrderStatusMeta(item.itemStatus, locale)
                                            : null;
                                          const canInlineReview =
                                            (ord.status === 'delivered' || item.itemStatus === 'delivered') &&
                                            Boolean(resolvedProductId);

                                          return (
                                            <div
                                              key={`${ord.orderNo}-${item.publicSku}-${idx}`}
                                              className="py-3.5 space-y-2.5"
                                            >
                                              <div className="flex items-center justify-between gap-3">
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
                                                      {itemStatusMeta && (
                                                        <>
                                                          {' · '}
                                                          <span className={`font-semibold ${itemStatusMeta.toneClass}`}>
                                                            {itemStatusMeta.label}
                                                          </span>
                                                        </>
                                                      )}
                                                    </p>
                                                  </div>
                                                </div>

                                                <div className="flex items-center gap-2.5 shrink-0">
                                                  {canInlineReview && (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setReviewTargetKey(
                                                          reviewTargetKey === itemReviewKey ? null : itemReviewKey,
                                                        );
                                                        setReviewRating(5);
                                                        setReviewComment('');
                                                        setReviewEvidenceText('');
                                                      }}
                                                      className="inline-flex min-h-[36px] items-center gap-1 px-2.5 rounded-lg border border-border bg-surface text-xs font-semibold text-ink hover:border-accent hover:text-accent cursor-pointer"
                                                    >
                                                      <Star className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                                                      <span>{locale === 'bn' ? 'রিভিউ' : 'Review'}</span>
                                                    </button>
                                                  )}
                                                  <span className="font-display text-base font-semibold text-ink tabular-nums">
                                                    {formatPoishaToBdt(item.lineSubtotalPoisha, locale)}
                                                  </span>
                                                </div>
                                              </div>

                                              {reviewTargetKey === itemReviewKey && resolvedProductId && (
                                                <div className="rounded-xl border border-border bg-surface/65 p-3.5 space-y-3">
                                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span className="text-xs font-bold text-ink">
                                                      {locale === 'bn' ? `${itemName} — যাচাইকৃত রিভিউ` : `Verified Review — ${itemName}`}
                                                    </span>
                                                    <div className="flex items-center gap-1" role="radiogroup" aria-label={locale === 'bn' ? 'রেটিং' : 'Rating'}>
                                                      {[1, 2, 3, 4, 5].map((starVal) => (
                                                        <button
                                                          key={starVal}
                                                          type="button"
                                                          onClick={() => setReviewRating(starVal)}
                                                          aria-label={`${starVal} star`}
                                                          aria-pressed={reviewRating === starVal}
                                                          className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md cursor-pointer ${
                                                            starVal <= reviewRating ? 'text-[#D97706]' : 'text-ink/25'
                                                          }`}
                                                        >
                                                          <Star className="w-4 h-4 fill-current" aria-hidden="true" />
                                                        </button>
                                                      ))}
                                                    </div>
                                                  </div>
                                                  <textarea
                                                    rows={2}
                                                    value={reviewComment}
                                                    onChange={(e) => setReviewComment(e.target.value)}
                                                    placeholder={locale === 'bn' ? 'পণ্যের মান ও অভিজ্ঞতা সম্পর্কে লিখুন (কমপক্ষে ৫ অক্ষর)...' : 'Share your experience with this item (min 5 chars)...'}
                                                    className={`${editorialInputClass} text-base sm:text-sm`}
                                                  />
                                                  <input
                                                    type="text"
                                                    value={reviewEvidenceText}
                                                    onChange={(e) => setReviewEvidenceText(e.target.value)}
                                                    placeholder={locale === 'bn' ? 'ছবির URL (ঐচ্ছিক, কমা দিয়ে আলাদা করুন)' : 'Photo URLs (optional, comma-separated)'}
                                                    className={`${editorialInputClass} text-base sm:text-sm`}
                                                  />
                                                  <div className="flex justify-end gap-2">
                                                    <button
                                                      type="button"
                                                      onClick={() => setReviewTargetKey(null)}
                                                      className="min-h-[40px] px-3.5 rounded-lg border border-border bg-white text-xs font-semibold text-ink cursor-pointer"
                                                    >
                                                      {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                                                    </button>
                                                    <button
                                                      type="button"
                                                      disabled={reviewSubmitting || reviewComment.trim().length < 5}
                                                      onClick={() => void handleSubmitInlineReview(ord.orderNo, resolvedProductId, itemReviewKey)}
                                                      className="min-h-[40px] px-4 rounded-lg bg-accent text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                                    >
                                                      {reviewSubmitting
                                                        ? locale === 'bn' ? 'জমা হচ্ছে…' : 'Submitting…'
                                                        : locale === 'bn' ? 'রিভিউ জমা দিন' : 'Submit Review'}
                                                    </button>
                                                  </div>
                                                </div>
                                              )}

                                              {reviewFeedback?.key === itemReviewKey && (
                                                <p
                                                  role={reviewFeedback.type === 'success' ? 'status' : 'alert'}
                                                  className={`text-xs font-medium p-2.5 rounded-lg border ${
                                                    reviewFeedback.type === 'success'
                                                      ? 'text-success border-success/35 bg-surface'
                                                      : 'text-danger border-danger/35 bg-surface'
                                                  }`}
                                                >
                                                  {reviewFeedback.text}
                                                </p>
                                              )}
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

                                      {/* Quiet Financial & Delivery Strip (including Refund & Courier Deduction when present) */}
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
                                          {(ord.refundAmountPoisha ?? 0) > 0 && (
                                            <span className="font-semibold text-[#15803D]">
                                              {locale === 'bn' ? 'রিফান্ড:' : 'Refund:'}{' '}
                                              {formatPoishaToBdt(ord.refundAmountPoisha ?? 0, locale)}
                                            </span>
                                          )}
                                          {(ord.courierDeductionPoisha ?? 0) > 0 && (
                                            <span className="text-[#B45309]">
                                              {locale === 'bn' ? 'কুরিয়ার কর্তন:' : 'Courier deduction:'}{' '}
                                              {formatPoishaToBdt(ord.courierDeductionPoisha ?? 0, locale)}
                                            </span>
                                          )}
                                          {typeof ord.netPaidPoisha === 'number' && (ord.refundAmountPoisha ?? 0) > 0 && (
                                            <span className="font-semibold text-ink">
                                              {locale === 'bn' ? 'নিট পরিশোধিত:' : 'Net paid:'}{' '}
                                              {formatPoishaToBdt(ord.netPaidPoisha, locale)}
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

                                      {/* Action Bar (with strict 24h return countdown & auto-hide) */}
                                      {(() => {
                                        const retWin = getReturnWindowInfo(ord, returnWindowHours, nowMs);
                                        return (
                                          <div className="px-4 sm:px-6 py-3.5 border-t border-border bg-surface/50 space-y-3">
                                            {cardInvoiceError && (
                                              <p
                                                role="alert"
                                                className="text-xs font-medium text-danger p-3 rounded-lg border border-danger/30 bg-white"
                                              >
                                                {cardInvoiceError}
                                              </p>
                                            )}

                                            {ord.status === 'delivered' && (
                                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                                {retWin.eligible ? (
                                                  <span className="inline-flex items-center gap-1.5 font-medium text-[#B45309]">
                                                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                                    <span>
                                                      {retWin.isOverride
                                                        ? locale === 'bn'
                                                          ? 'অ্যাডমিন অনুমোদনে রিটার্ন উন্মুক্ত'
                                                          : 'Return enabled via Admin Override'
                                                        : retWin.remainingLabel
                                                        ? locale === 'bn'
                                                          ? `রিটার্নের সময় বাকি: ${retWin.remainingLabel} (${formatLocaleNumber(returnWindowHours, 'bn')} ঘণ্টার নীতি)`
                                                          : `Return window remaining: ${retWin.remainingLabel} (${returnWindowHours}h policy)`
                                                        : locale === 'bn'
                                                        ? `${formatLocaleNumber(returnWindowHours, 'bn')} ঘণ্টার মধ্যে রিটার্ন অনুরোধ করতে পারবেন`
                                                        : `Eligible for return within ${returnWindowHours}h of delivery`}
                                                    </span>
                                                  </span>
                                                ) : retWin.expired ? (
                                                  <span className="inline-flex items-center gap-1.5 text-muted">
                                                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                                    <span>
                                                      {locale === 'bn'
                                                        ? `রিটার্নের সময়সীমা (${formatLocaleNumber(returnWindowHours, 'bn')} ঘণ্টা) শেষ হয়েছে`
                                                        : `Return window (${returnWindowHours}h) has expired`}
                                                    </span>
                                                  </span>
                                                ) : null}
                                              </div>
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

                                                {retWin.eligible && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      const nextOpen = returnTargetOrderNo === ord.orderNo ? null : ord.orderNo;
                                                      setReturnTargetOrderNo(nextOpen);
                                                      setReturnFeedback(null);
                                                      if (nextOpen) {
                                                        const defaults: Record<string, number> = {};
                                                        for (const it of ord.items) {
                                                          const vId = it.variantId || catalogBySku.get(it.publicSku)?.variantId;
                                                          if (vId) defaults[vId] = it.quantity;
                                                        }
                                                        setReturnSelectedItems(defaults);
                                                      }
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

                                            {returnTargetOrderNo === ord.orderNo && retWin.eligible && (
                                              <div className="w-full pt-4 mt-2 border-t border-border space-y-4">
                                                <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink">
                                                  {locale === 'bn'
                                                    ? `${ord.orderNo}-এর জন্য রিটার্ন অনুরোধ ফর্ম (আংশিক বা সম্পূর্ণ)`
                                                    : `Return Request for ${ord.orderNo} (Partial or Full)`}
                                                </p>

                                                {/* Partial-item selection checkboxes & quantity */}
                                                <div className="space-y-2 rounded-lg border border-border bg-white p-3">
                                                  <span className="block text-[11px] font-semibold text-ink/80">
                                                    {locale === 'bn' ? 'কোন পণ্য(গুলো) রিটার্ন করবেন নির্বাচন করুন:' : 'Select item(s) to return:'}
                                                  </span>
                                                  {ord.items.map((it, idx) => {
                                                    const vId = it.variantId || catalogBySku.get(it.publicSku)?.variantId || it.publicSku;
                                                    const selectedQty = returnSelectedItems[vId] ?? 0;
                                                    const checked = selectedQty > 0;
                                                    return (
                                                      <div key={`${vId}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1">
                                                        <label className="inline-flex items-center gap-2 min-w-0 cursor-pointer">
                                                          <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={(e) =>
                                                              setReturnSelectedItems((prev) => ({
                                                                ...prev,
                                                                [vId]: e.target.checked ? it.quantity : 0,
                                                              }))
                                                            }
                                                            className="w-4 h-4 accent-accent"
                                                          />
                                                          <span className="truncate font-medium text-ink">
                                                            {localizedField(it, 'productNameBn', locale)} ({localizedField(it, 'variantTitleBn', locale)})
                                                          </span>
                                                        </label>
                                                        {checked && it.quantity > 1 && (
                                                          <select
                                                            aria-label={locale === 'bn' ? 'রিটার্ন পরিমাণ' : 'Return quantity'}
                                                            value={selectedQty}
                                                            onChange={(e) =>
                                                              setReturnSelectedItems((prev) => ({
                                                                ...prev,
                                                                [vId]: Number(e.target.value),
                                                              }))
                                                            }
                                                            className="min-h-[36px] rounded border border-border bg-surface px-2 text-xs font-mono"
                                                          >
                                                            {Array.from({ length: it.quantity }, (_, n) => n + 1).map((qty) => (
                                                              <option key={qty} value={qty}>
                                                                {formatLocaleNumber(qty, locale)} / {formatLocaleNumber(it.quantity, locale)}
                                                              </option>
                                                            ))}
                                                          </select>
                                                        )}
                                                      </div>
                                                    );
                                                  })}
                                                </div>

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
                                                      <option value="missing_parts">
                                                        {locale === 'bn'
                                                          ? 'অংশ বা আইটেম কম এসেছে (Missing Parts)'
                                                          : 'Missing Parts'}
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
                                                      className={`${editorialInputClass} text-base sm:text-sm`}
                                                    />
                                                  </div>
                                                </div>

                                                <div className="space-y-1.5">
                                                  <label htmlFor={`ret-evidence-${ord.orderNo}`} className={editorialFieldLabel}>
                                                    {locale === 'bn' ? 'প্রমাণের ছবির লিংক (ঐচ্ছিক, সর্বোচ্চ ৫টি)' : 'Photo Evidence URLs (Optional, up to 5)'}
                                                  </label>
                                                  <input
                                                    id={`ret-evidence-${ord.orderNo}`}
                                                    type="text"
                                                    value={returnEvidenceText}
                                                    onChange={(e) => setReturnEvidenceText(e.target.value)}
                                                    placeholder="https://..."
                                                    className={`${editorialInputClass} text-base sm:text-sm`}
                                                  />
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
                                        );
                                      })()}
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
                    {/* 5A. Locked Customer Identity (USER-xxxxxx, Name, Primary Mobile) + OTP-Verified Email */}
                    <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-4 sm:space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-3">
                            <span aria-hidden="true" className={sectionIconChip}>
                              <ContactRound className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                            </span>
                            <h2 className="font-display text-2xl sm:text-[1.65rem] font-semibold text-ink">
                              {locale === 'bn' ? 'ব্যক্তিগত পরিচয় ও তথ্য' : 'Personal Identity'}
                            </h2>
                            {customerPublicId && (
                              <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-surface border border-accent/35 text-accent">
                                {customerPublicId}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink/65 mt-1.5 flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                            <span>
                              {locale === 'bn'
                                ? 'নিরাপত্তার কারণে নিবন্ধিত পূর্ণ নাম ও প্রাইমারি মোবাইল নম্বর স্বয়ংক্রিয়ভাবে পরিবর্তন করা যায় না। পরিবর্তনের জন্য সাপোর্টে যোগাযোগ করুন।'
                                : 'Registered full name and primary mobile number are locked for security. Contact customer support for verified identity updates.'}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label htmlFor="prof-name" className={editorialFieldLabel}>
                            {locale === 'bn' ? 'নিবন্ধিত পূর্ণ নাম (লকড)' : 'Registered Full Name (Locked)'}
                          </label>
                          <div className="relative">
                            <input
                              id="prof-name"
                              type="text"
                              value={profName}
                              readOnly
                              aria-readonly="true"
                              className={`${editorialInputClass} bg-surface/80 text-ink/80 pr-9 cursor-not-allowed`}
                            />
                            <Lock className="w-4 h-4 text-muted absolute right-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="prof-phone" className={editorialFieldLabel}>
                            {locale === 'bn' ? 'প্রাইমারি মোবাইল নম্বর (লকড)' : 'Primary Mobile Number (Locked)'}
                          </label>
                          <div className="relative">
                            <input
                              id="prof-phone"
                              type="tel"
                              value={profPhone}
                              readOnly
                              aria-readonly="true"
                              className={`${editorialInputClass} font-mono bg-surface/80 text-ink/80 pr-9 cursor-not-allowed`}
                            />
                            <Lock className="w-4 h-4 text-muted absolute right-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                          </div>
                        </div>
                      </div>

                      {/* OTP-Verified Email Update */}
                      <form onSubmit={handleVerifyEmailChange} className="pt-4 border-t border-border space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
                          <div className="space-y-1.5">
                            <label htmlFor="prof-email" className={editorialFieldLabel}>
                              {locale === 'bn' ? 'ইমেইল ঠিকানা (ওটিপি যাচাইয়ের মাধ্যমে যোগ/পরিবর্তন)' : 'Email Address (Add / Update via OTP)'}
                            </label>
                            <input
                              id="prof-email"
                              type="email"
                              inputMode="email"
                              value={emailChangeInput}
                              onChange={(e) => setEmailChangeInput(e.target.value)}
                              placeholder="name@example.com"
                              autoComplete="email"
                              maxLength={254}
                              className={`${editorialInputClass} text-base sm:text-sm`}
                            />
                          </div>
                          <button
                            type="button"
                            disabled={emailChangeBusy || !emailChangeInput.includes('@')}
                            onClick={() => void handleRequestEmailChangeOtp()}
                            className={`${outlineEditorialBtn} w-full md:w-auto`}
                          >
                            {emailChangeBusy
                              ? locale === 'bn' ? 'পাঠানো হচ্ছে…' : 'Sending…'
                              : locale === 'bn' ? 'যাচাইকরণ ওটিপি পাঠান' : 'Send Verification OTP'}
                          </button>
                        </div>

                        {emailChangeOtpSent && (
                          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={emailChangeOtp}
                              onChange={(e) => setEmailChangeOtp(e.target.value)}
                              placeholder={locale === 'bn' ? 'ইমেইলে পাঠানো ৬ সংখ্যার ওটিপি' : '6-digit Email OTP'}
                              required
                              className={`${editorialInputClass} sm:max-w-[240px] font-mono text-base sm:text-sm`}
                            />
                            <button type="submit" disabled={emailChangeBusy} className={primaryEditorialBtn}>
                              {locale === 'bn' ? 'ইমেইল নিশ্চিত করুন' : 'Verify & Save Email'}
                            </button>
                          </div>
                        )}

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
                      onClick={() => openAuthModal({ mode: 'login', targetTab: 'addresses', onSuccess: () => setActiveTab('addresses') })}
                      className={`${primaryEditorialBtn} w-full sm:w-auto`}
                    >
                      {locale === 'bn' ? 'লগইন করুন' : 'Sign In'}
                    </button>
                  </section>
                )}

                {/* 5C. Saved Address Book + On-Demand Add / Edit Address Panel */}
                <section className="bg-white p-4 sm:p-8 rounded-xl border border-border shadow-[0_8px_24px_rgba(27,67,50,0.03)] space-y-4 sm:space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                    <div>
                      <h2 className="font-display text-2xl sm:text-[1.65rem] font-semibold text-ink">
                        {locale === 'bn' ? 'সংরক্ষিত ডেলিভারি ঠিকানা' : 'Saved Addresses'}
                      </h2>
                      <p className="text-xs text-ink/65 mt-0.5">
                        {locale === 'bn'
                          ? `বাসা, অফিস বা উপহারের ঠিকানা সংরক্ষণ ও এডিট করুন (${formatLocaleNumber(savedAddresses.length, locale)})`
                          : `Save and edit home, office, or gift delivery addresses (${savedAddresses.length})`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (isAddAddressOpen) {
                          resetAddressForm();
                          setIsAddAddressOpen(false);
                        } else {
                          resetAddressForm();
                          setIsAddAddressOpen(true);
                        }
                      }}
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

                  {addrFeedback && (
                    <p
                      role={addrFeedback.type === 'success' ? 'status' : 'alert'}
                      className={`text-xs font-medium p-3 rounded-lg border ${
                        addrFeedback.type === 'success'
                          ? 'text-success border-success/35 bg-surface'
                          : 'text-danger border-danger/35 bg-surface'
                      }`}
                    >
                      {addrFeedback.text}
                    </p>
                  )}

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
                        const typeLabel =
                          addr.addressType === 'office'
                            ? locale === 'bn' ? 'অফিস' : 'Office'
                            : addr.addressType === 'business'
                            ? locale === 'bn' ? 'ব্যবসা' : 'Business'
                            : addr.addressType === 'other'
                            ? locale === 'bn' ? 'অন্যান্য' : 'Other'
                            : locale === 'bn' ? 'বাসা' : 'Home';
                        return (
                          <div
                            key={addr.id}
                            className={`p-4 border rounded-xl bg-surface flex flex-col justify-between gap-3 text-xs ${
                              addr.isDefault ? 'border-accent' : 'border-border'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink/65">
                                  <span className="font-bold text-ink">{addr.label}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-border text-ink/75">{typeLabel}</span>
                                  {addr.isDefault && (
                                    <span className="px-1.5 py-0.5 rounded bg-accent text-white font-semibold">
                                      {locale === 'bn' ? 'ডিফল্ট' : 'Default'}
                                    </span>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span>{geo.postCode}</span>
                                </div>
                                <p className="font-medium text-sm text-ink pt-0.5">
                                  {addr.streetAddress}
                                </p>
                                {(addr.recipientName || addr.deliveryPhone) && (
                                  <p className="text-ink/80 font-mono text-[11px]">
                                    {addr.recipientName ? `${addr.recipientName}` : ''}
                                    {addr.recipientName && addr.deliveryPhone ? ' · ' : ''}
                                    {addr.deliveryPhone ?? ''}
                                  </p>
                                )}
                                <p className="text-ink/70">
                                  {savedLocality ? `${savedLocality}, ` : ''}
                                  {addr.postOffice ? `${addr.postOffice}, ` : ''}
                                  {locale === 'bn' ? upz?.name_bn : upz?.name_en},{' '}
                                  {locale === 'bn' ? dist?.name_bn : dist?.name_en}
                                  {addr.landmark ? ` (${addr.landmark})` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openEditAddress(addr)}
                                  aria-label={locale === 'bn' ? 'ঠিকানা এডিট করুন' : 'Edit address'}
                                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-ink/60 hover:text-accent cursor-pointer rounded-lg hover:bg-white transition-colors"
                                >
                                  <Pencil className="w-4 h-4" aria-hidden="true" />
                                </button>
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
                                      void handleRemoveAddress(addr.id);
                                    }
                                  }}
                                  aria-label={uiText('Remove address', locale)}
                                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-ink/50 hover:text-danger cursor-pointer rounded-lg hover:bg-white transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            {verifiedPhone && (
                              <div className="pt-2 border-t border-border/80 flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-ink/55 truncate">
                                  {geo.recipientCity} → {geo.recipientZone}
                                </span>
                                {!addr.isDefault && (
                                  <button
                                    type="button"
                                    onClick={() => void handlePromoteAddressToDefault(addr)}
                                    className="inline-flex min-h-[36px] items-center font-mono text-[11px] uppercase tracking-[0.06em] text-ink hover:text-[var(--store-terracotta)] underline underline-offset-4 cursor-pointer"
                                  >
                                    {locale === 'bn' ? 'ডিফল্ট হিসেবে ব্যবহার করুন' : 'Use as Default'}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* On-Demand Unified Add New Address Form (Backend-Synced) */}
                  {isAddAddressOpen && (
                    <form
                      onSubmit={handleSaveAddress}
                      className="p-4 sm:p-6 rounded-xl bg-surface border border-border space-y-4"
                    >
                      {editingAddressId && (
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-border text-xs font-semibold text-accent">
                          <span>
                            {locale === 'bn' ? 'সংরক্ষিত ঠিকানা সম্পাদনা করছেন' : 'Editing saved address'}
                          </span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label htmlFor="addr-type" className={editorialFieldLabel}>
                            {locale === 'bn' ? 'ঠিকানার ধরন *' : 'Address Type *'}
                          </label>
                          <select
                            id="addr-type"
                            value={addrType}
                            onChange={(e) => setAddrType(e.target.value as typeof addrType)}
                            className={editorialSelectClass}
                          >
                            <option value="home">{locale === 'bn' ? 'বাসা (Home)' : 'Home'}</option>
                            <option value="office">{locale === 'bn' ? 'অফিস (Office)' : 'Office'}</option>
                            <option value="business">{locale === 'bn' ? 'ব্যবসা (Business)' : 'Business'}</option>
                            <option value="other">{locale === 'bn' ? 'অন্যান্য (Other)' : 'Other'}</option>
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="addr-label" className={editorialFieldLabel}>
                            {locale === 'bn' ? 'ঠিকানার নাম (যেমন: ধানমন্ডি বাসা)' : 'Address Label (e.g. Dhanmondi Home)'}
                          </label>
                          <input
                            id="addr-label"
                            type="text"
                            value={addrLabel}
                            onChange={(e) => setAddrLabel(e.target.value)}
                            placeholder={locale === 'bn' ? 'যেমন: অফিস' : 'e.g. Office'}
                            className={`${editorialInputClass} text-base sm:text-sm`}
                          />
                        </div>
                      </div>

                      {!addrIsDefault ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label htmlFor="addr-recipient-name" className={editorialFieldLabel}>
                              {locale === 'bn' ? 'ভিন্ন প্রাপকের নাম (ঐচ্ছিক)' : 'Different Recipient Name (Optional)'}
                            </label>
                            <input
                              id="addr-recipient-name"
                              type="text"
                              value={addrRecipientName}
                              onChange={(e) => setAddrRecipientName(e.target.value)}
                              placeholder={locale === 'bn' ? 'ফাঁকা রাখলে মেইন অ্যাকাউন্টের নাম থাকবে' : 'Leave blank to use main account name'}
                              className={`${editorialInputClass} text-base sm:text-sm`}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label htmlFor="addr-delivery-phone" className={editorialFieldLabel}>
                              {locale === 'bn' ? 'ভিন্ন ডেলিভারি মোবাইল (ঐচ্ছিক)' : 'Different Delivery Phone (Optional)'}
                            </label>
                            <input
                              id="addr-delivery-phone"
                              type="tel"
                              inputMode="tel"
                              value={addrDeliveryPhone}
                              onChange={(e) => setAddrDeliveryPhone(e.target.value)}
                              placeholder={locale === 'bn' ? 'ফাঁকা রাখলে মেইন নম্বর থাকবে' : 'Leave blank to use main phone'}
                              className={`${editorialInputClass} font-mono text-base sm:text-sm`}
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-ink/70 rounded-lg border border-border bg-white px-3 py-2">
                          {locale === 'bn'
                            ? 'ডিফল্ট ঠিকানায় সবসময় আপনার মেইন অ্যাকাউন্টের নাম ও মোবাইল নম্বর স্বয়ংক্রিয়ভাবে ব্যবহৃত হবে।'
                            : 'Default address always uses your main account name and primary phone number.'}
                        </p>
                      )}

                      <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={addrIsDefault}
                          onChange={(e) => setAddrIsDefault(e.target.checked)}
                          className="w-4 h-4 accent-accent"
                        />
                        <span>{locale === 'bn' ? 'এটি ডিফল্ট ডেলিভারি ঠিকানা হিসেবে সেট করুন' : 'Set as default delivery address'}</span>
                      </label>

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
                          onClick={() => {
                            resetAddressForm();
                            setIsAddAddressOpen(false);
                          }}
                          className="min-h-[44px] px-4 rounded-lg border border-border bg-white text-ink font-mono text-xs uppercase tracking-[0.1em] hover:border-accent cursor-pointer"
                        >
                          {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                        </button>
                        <button type="submit" disabled={addrSaving} className={primaryEditorialBtn}>
                          <span>
                            {addrSaving
                              ? locale === 'bn'
                                ? 'সংরক্ষণ হচ্ছে…'
                                : 'Saving…'
                              : editingAddressId
                                ? locale === 'bn'
                                  ? 'ঠিকানা আপডেট করুন'
                                  : 'Update Address'
                                : locale === 'bn'
                                  ? 'ঠিকানা সংরক্ষণ করুন'
                                  : 'Save Address'}
                          </span>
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
