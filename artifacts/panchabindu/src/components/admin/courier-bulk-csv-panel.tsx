'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  RotateCcw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CourierBulkExportFormat,
  CourierProvider,
  CourierProviderPublicDTO,
  OrderGridRowDTO,
  OrderStatus,
} from '@/types/domain';
import {
  normalizeBdPostServiceType,
  resolveDefaultBulkExportFormat,
  type CanonicalBdPostServiceType,
} from '@/lib/admin/order-management';
import {
  buildCourierBulkExportBundle,
  escapeCsvCell,
  getCourierAmountHeader,
  getCourierFormatHeaders,
  type CourierPreviewRow,
  type ExporterProductWeightLookup,
  type ExporterSiteSettingsInput,
} from '@/lib/courier/bulk-csv-exporter';
import {
  resolveCourierGeoForAddress,
  getPathaoZonesForDistrict,
} from '@/lib/geo/bd-courier-geo';
import {
  BD_DISTRICTS,
  getThanasByDistrict,
} from '@/lib/geo/bd-geocode';
import { formatPoishaToBdt } from '@/lib/money';
import {
  Button,
  FunctionInfoBadge,
  InfoTooltip,
  Input,
} from '@/components/ui/primitives';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { useLocaleStore } from '@/store/use-locale-store';

export interface CourierBulkCsvPanelProps {
  orders: Array<Partial<OrderGridRowDTO>>;
  products?: ExporterProductWeightLookup[];
  siteSettings?: ExporterSiteSettingsInput;
  hubProviders?: CourierProviderPublicDTO[];
  locale?: 'bn' | 'en';
  isSuperAdmin?: boolean;
  onExecuteOperation: (payload: Record<string, unknown>) => Promise<void>;
  onOpenOrderEditor?: (orderNo: string) => void;
  /** Initial status scope when launching from explicitly selected order rows. */
  initialStatuses?: OrderStatus[];
  compact?: boolean;
}

const ALL_STATUSES: Array<{ value: OrderStatus; labelBn: string }> = [
  { value: 'pending_confirmation', labelBn: 'কনফার্মেশনের অপেক্ষায় (Pending)' },
  { value: 'confirmed', labelBn: 'কনফার্মড (Confirmed)' },
  { value: 'packed', labelBn: 'প্যাকড (Packed)' },
  { value: 'shipped', labelBn: 'শিপড (Shipped)' },
  { value: 'out_for_delivery', labelBn: 'ডেলিভারির পথে (Out for delivery)' },
  { value: 'delivered', labelBn: 'ডেলিভারড (Delivered)' },
  { value: 'return_initiated', labelBn: 'রিটার্ন শুরু (Return initiated)' },
  { value: 'returned', labelBn: 'রিটার্ন সম্পন্ন (Returned)' },
  { value: 'cancelled', labelBn: 'বাতিল (Cancelled)' },
];

interface FormatOptionMeta {
  key: CourierBulkExportFormat;
  label: string;
  shortLabel: string;
  cols: number;
}

const FORMAT_OPTIONS: readonly FormatOptionMeta[] = [
  {
    key: 'pathao',
    label: 'Pathao Courier (14-Column Official CSV)',
    shortLabel: 'Pathao (14-Col)',
    cols: 14,
  },
  {
    key: 'steadfast',
    label: 'Steadfast Courier (6-Column CSV)',
    shortLabel: 'Steadfast (6-Col)',
    cols: 6,
  },
  {
    key: 'bd_post',
    label: 'Bangladesh Post / ডাক বিভাগ (18-Column Manifest)',
    shortLabel: 'BD Post (18-Col)',
    cols: 18,
  },
  {
    key: 'redx',
    label: 'RedX (8-Column CSV)',
    shortLabel: 'RedX (8-Col)',
    cols: 8,
  },
  {
    key: 'carrybee',
    label: 'CarryBee (10-Column CSV)',
    shortLabel: 'CarryBee (10-Col)',
    cols: 10,
  },
  {
    key: 'paperfly',
    label: 'Paperfly (9-Column CSV)',
    shortLabel: 'Paperfly (9-Col)',
    cols: 9,
  },
  {
    key: 'ecourier',
    label: 'eCourier (10-Column CSV)',
    shortLabel: 'eCourier (10-Col)',
    cols: 10,
  },
  {
    key: 'generic',
    label: 'Custom / Branch Courier (11-Column CSV)',
    shortLabel: 'Custom / Branch (11-Col)',
    cols: 11,
  },
];

const KNOWN_PROVIDERS: readonly CourierProvider[] = [
  'pathao',
  'steadfast',
  'bd_post',
  'redx',
  'carrybee',
  'paperfly',
  'ecourier',
  'manual',
];

function toSafeCourierProvider(raw: string | undefined): CourierProvider {
  if (raw && (KNOWN_PROVIDERS as readonly string[]).includes(raw)) {
    return raw as CourierProvider;
  }
  return 'pathao';
}

/** Customer-visible courier instructions must never inherit a private staff note. */
export function courierInstructionDraft(order: Pick<OrderGridRowDTO, 'specialInstruction'>): string {
  return order.specialInstruction || '';
}

export function CourierBulkCsvPanel({
  orders,
  products = [],
  siteSettings,
  hubProviders = [],
  locale,
  isSuperAdmin = false,
  onExecuteOperation,
  onOpenOrderEditor,
  initialStatuses,
  compact = false,
}: CourierBulkCsvPanelProps) {
  const storeLocale = useLocaleStore((s) => s.adminLocale);
  const effectiveLocale = locale ?? storeLocale;
  const bn = effectiveLocale === 'bn';

  const defaultBulkFormat = useMemo(
    () => resolveDefaultBulkExportFormat(hubProviders, 'steadfast'),
    [hubProviders]
  );
  const formatManuallyChangedRef = useRef(false);
  const [format, setFormat] = useState<CourierBulkExportFormat>(() =>
    resolveDefaultBulkExportFormat(hubProviders, 'steadfast')
  );
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);

  useEffect(() => {
    if (!formatManuallyChangedRef.current) {
      setFormat(defaultBulkFormat);
    }
  }, [defaultBulkFormat]);

  const handleSelectFormat = (next: CourierBulkExportFormat) => {
    formatManuallyChangedRef.current = true;
    setFormat(next);
  };

  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedStatuses, setSelectedStatuses] = useState<OrderStatus[]>(() =>
    initialStatuses?.length ? [...new Set(initialStatuses)] : ['confirmed', 'packed']
  );
  const [providerFilter, setProviderFilter] = useState<CourierProvider | 'all'>('all');
  const [storeNameOverride, setStoreNameOverride] = useState<string>(
    siteSettings?.pathaoDefaultStoreName || ''
  );
  const [showOnlyFlagged, setShowOnlyFlagged] = useState<boolean>(false);
  const [forceIncludeFlagged, setForceIncludeFlagged] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [deselectedOrderNos, setDeselectedOrderNos] = useState<Set<string>>(() => new Set());

  // Prerequisite quick-save state (Pathao StoreName / BD Post sender)
  const [savingDefaults, setSavingDefaults] = useState<boolean>(false);
  const [senderNameDraft, setSenderNameDraft] = useState<string>(
    siteSettings?.courierSenderNameBn || siteSettings?.brandNameBn || siteSettings?.brandNameEn || ''
  );
  const [senderPhoneDraft, setSenderPhoneDraft] = useState<string>(
    siteSettings?.courierSenderPhone || siteSettings?.supportPhone || ''
  );
  const [senderAddressDraft, setSenderAddressDraft] = useState<string>(
    siteSettings?.courierSenderAddressBn || ''
  );
  const [senderPostCodeDraft, setSenderPostCodeDraft] = useState<string>(
    siteSettings?.courierSenderPostCode || ''
  );

  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);
  const [busyOrderNo, setBusyOrderNo] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState<boolean>(false);
  const [syncNotice, setSyncNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Inline Fix Row Drawer state
  const [editingOrder, setEditingOrder] = useState<Partial<OrderGridRowDTO> | null>(null);
  const [editDistrictId, setEditDistrictId] = useState<number>(47);
  const [editUpazilaId, setEditUpazilaId] = useState<number>(365);
  const [editPostCode, setEditPostCode] = useState<string>('');
  const [editRecipientCity, setEditRecipientCity] = useState<string>('');
  const [editRecipientZone, setEditRecipientZone] = useState<string>('');
  const [editRecipientArea, setEditRecipientArea] = useState<string>('');
  const [editStreetAddress, setEditStreetAddress] = useState<string>('');
  const [editCustomerPhone, setEditCustomerPhone] = useState<string>('');
  const [editStoreName, setEditStoreName] = useState<string>('');
  const [editItemType, setEditItemType] = useState<'parcel' | 'document' | 'fragile'>('parcel');
  const [editWeightGrams, setEditWeightGrams] = useState<number>(500);
  const [editSpecialInstruction, setEditSpecialInstruction] = useState<string>('');
  const [editBdPostServiceType, setEditBdPostServiceType] =
    useState<CanonicalBdPostServiceType>('VPP_PARCEL');
  const [editCourierProvider, setEditCourierProvider] = useState<CourierProvider>('pathao');
  const idPrefix = useId();
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const normalizedOrders = useMemo(() => {
    return orders.filter((o): o is OrderGridRowDTO => Boolean(o && o.orderNo));
  }, [orders]);

  const effectiveSiteSettings = useMemo<ExporterSiteSettingsInput>(() => {
    return {
      ...siteSettings,
      pathaoDefaultStoreName:
        storeNameOverride.trim() || siteSettings?.pathaoDefaultStoreName || '',
      courierSenderNameBn: senderNameDraft.trim() || siteSettings?.courierSenderNameBn,
      courierSenderPhone: senderPhoneDraft.trim() || siteSettings?.courierSenderPhone,
      courierSenderAddressBn: senderAddressDraft.trim() || siteSettings?.courierSenderAddressBn,
      courierSenderPostCode: senderPostCodeDraft.trim() || siteSettings?.courierSenderPostCode,
    };
  }, [
    siteSettings,
    storeNameOverride,
    senderNameDraft,
    senderPhoneDraft,
    senderAddressDraft,
    senderPostCodeDraft,
  ]);

  const preview = useMemo(() => {
    return buildCourierBulkExportBundle({
      format,
      orders: normalizedOrders,
      orderLines: [],
      products,
      siteSettings: effectiveSiteSettings,
      fromDate: dateFrom || undefined,
      toDate: dateTo || undefined,
      statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
      courierProviderFilter: providerFilter,
      storeNameOverride: storeNameOverride.trim() || undefined,
      forceExportFlagged: forceIncludeFlagged,
    });
  }, [
    format,
    normalizedOrders,
    products,
    effectiveSiteSettings,
    dateFrom,
    dateTo,
    selectedStatuses,
    providerFilter,
    storeNameOverride,
    forceIncludeFlagged,
  ]);

  const displayedRows = useMemo(() => {
    return preview.previewRows.filter((r: CourierPreviewRow) => {
      if (showOnlyFlagged && r.isReady) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${r.orderNo} ${r.editSeed.customerName} ${r.editSeed.customerPhone} ${r.editSeed.recipientCity} ${r.editSeed.recipientZone} ${r.editSeed.postCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [preview.previewRows, showOnlyFlagged, searchQuery]);

  // Selection + readiness + search/warning filters all govern the final export payload.
  const outputRows = useMemo(() => {
    return displayedRows.filter(
      (row) => !deselectedOrderNos.has(row.orderNo) && (forceIncludeFlagged || row.isReady)
    );
  }, [displayedRows, deselectedOrderNos, forceIncludeFlagged]);

  const batchTotals = useMemo(() => {
    const amountHeader = getCourierAmountHeader(format);
    let totalCodTaka = 0;
    let totalWeightGrams = 0;
    for (const row of outputRows) {
      const rawAmount = Number(String(row.values[amountHeader] ?? '0').replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(rawAmount) && rawAmount > 0) {
        totalCodTaka += rawAmount;
      }
      totalWeightGrams += Math.max(0, Number(row.editSeed.totalWeightGrams || 0));
    }
    return {
      totalCodPoisha: Math.round(totalCodTaka * 100),
      totalWeightKg: totalWeightGrams / 1000,
    };
  }, [outputRows, format]);

  const csvContent = useMemo(() => {
    return `\uFEFF${preview.headers.join(',')}\r\n${outputRows
      .map((row) => preview.headers.map((header) => escapeCsvCell(row.values[header])).join(','))
      .join('\r\n')}`;
  }, [preview.headers, outputRows]);

  const customBranchCouriers = useMemo(() => {
    return hubProviders.filter((p) => p.mode === 'manual' && p.slug !== 'bd_post' && p.isActive);
  }, [hubProviders]);

  const needsPathaoStoreName =
    format === 'pathao' &&
    !storeNameOverride.trim() &&
    !(siteSettings?.pathaoDefaultStoreName || '').trim();

  const needsBdPostSender =
    format === 'bd_post' &&
    (!senderAddressDraft.trim() || !/^\d{4}$/.test(senderPostCodeDraft.trim()));

  const toggleRowSelection = (orderNo: string) => {
    setDeselectedOrderNos((prev) => {
      const next = new Set(prev);
      if (next.has(orderNo)) {
        next.delete(orderNo);
      } else {
        next.add(orderNo);
      }
      return next;
    });
  };

  const selectAllVisible = () => {
    setDeselectedOrderNos((prev) => {
      const next = new Set(prev);
      for (const row of displayedRows) {
        next.delete(row.orderNo);
      }
      return next;
    });
  };

  const selectReadyVisibleOnly = () => {
    setDeselectedOrderNos((prev) => {
      const next = new Set(prev);
      for (const row of displayedRows) {
        if (row.isReady) {
          next.delete(row.orderNo);
        } else {
          next.add(row.orderNo);
        }
      }
      return next;
    });
  };

  const clearVisibleSelection = () => {
    setDeselectedOrderNos((prev) => {
      const next = new Set(prev);
      for (const row of displayedRows) {
        next.add(row.orderNo);
      }
      return next;
    });
  };

  const handleSavePrerequisiteDefaults = async (kind: 'pathao' | 'bd_post') => {
    if (!isSuperAdmin || savingDefaults) return;
    setSavingDefaults(true);
    setSyncNotice(null);
    try {
      if (kind === 'pathao') {
        const clean = storeNameOverride.trim();
        if (!clean) {
          setSyncNotice({
            type: 'error',
            text: bn
              ? 'সংরক্ষণ করতে আগে Pathao StoreName লিখুন।'
              : 'Enter a Pathao StoreName before saving.',
          });
          return;
        }
        await onExecuteOperation({
          operation: 'update_branding_thresholds',
          patch: { pathaoDefaultStoreName: clean },
        });
        setSyncNotice({
          type: 'info',
          text: bn
            ? `Pathao ডিফল্ট StoreName "${clean}" সংরক্ষিত হয়েছে।`
            : `Saved default Pathao StoreName "${clean}".`,
        });
      } else {
        await onExecuteOperation({
          operation: 'update_branding_thresholds',
          patch: {
            courierSenderNameBn: senderNameDraft.trim() || undefined,
            courierSenderPhone: senderPhoneDraft.trim() || undefined,
            courierSenderAddressBn: senderAddressDraft.trim() || undefined,
            courierSenderPostCode: senderPostCodeDraft.trim() || undefined,
          },
        });
        setSyncNotice({
          type: 'info',
          text: bn
            ? 'ডাক বিভাগের প্রেরকের ঠিকানা ও পোস্টকোড সংরক্ষিত হয়েছে।'
            : 'Saved BD Post sender address & post code defaults.',
        });
      }
    } catch (error) {
      setSyncNotice({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : bn
            ? 'ডিফল্ট সংরক্ষণ করা যায়নি।'
            : 'Could not save defaults.',
      });
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleResetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setProviderFilter('all');
    setSearchQuery('');
    setShowOnlyFlagged(false);
    setSelectedStatuses(['confirmed', 'packed']);
  };

  const toggleStatus = (status: OrderStatus) => {
    setSelectedStatuses((prev) =>
      prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status]
    );
  };

  const openFixRowModal = (orderNo: string) => {
    setEditError(null);
    const found = normalizedOrders.find((o) => o.orderNo === orderNo);
    if (!found) return;
    const geo = resolveCourierGeoForAddress({
      districtId: found.districtId,
      districtNameEn: found.districtNameEn,
      upazilaId: found.upazilaId,
      upazilaNameEn: found.upazilaNameEn,
      streetAddress: found.streetAddress,
      landmark: found.landmark,
      existingPostCode: found.postCode,
      existingCity: found.recipientCity,
      existingZone: found.recipientZone,
      existingArea: found.recipientArea,
    });
    setEditingOrder(found);
    setEditDistrictId(found.districtId ?? 47);
    setEditUpazilaId(found.upazilaId ?? 365);
    setEditPostCode(found.postCode || geo.postCode);
    setEditRecipientCity(found.recipientCity || geo.recipientCity);
    setEditRecipientZone(found.recipientZone || geo.recipientZone);
    setEditRecipientArea(found.recipientArea || geo.recipientArea);
    setEditStreetAddress(found.streetAddress || '');
    setEditCustomerPhone(found.customerPhone || '');
    setEditStoreName(
      found.pathaoStoreName ||
        storeNameOverride ||
        siteSettings?.pathaoDefaultStoreName ||
        ''
    );
    setEditItemType(found.pathaoItemType || 'parcel');
    const safeSeed = preview.previewRows.find((row) => row.orderNo === orderNo)?.editSeed;
    setEditWeightGrams(safeSeed?.totalWeightGrams ?? found.totalWeightGrams ?? 500);
    // Delivery-facing text must never be populated from private staff notes.
    setEditSpecialInstruction(courierInstructionDraft(found));
    setEditBdPostServiceType(
      normalizeBdPostServiceType(
        found.bdPostServiceType,
        (found.codCollectablePoisha ?? 1) > 0
      )
    );
    setEditCourierProvider(toSafeCourierProvider(found.courierProvider));
  };

  const handleDistrictChangeInFix = (newDistId: number) => {
    setEditDistrictId(newDistId);
    const upazilas = getThanasByDistrict(newDistId);
    const firstUpz = upazilas[0]?.id ?? 365;
    setEditUpazilaId(firstUpz);
    const synced = resolveCourierGeoForAddress({
      districtId: newDistId,
      upazilaId: firstUpz,
      streetAddress: editStreetAddress,
    });
    setEditPostCode(synced.postCode);
    setEditRecipientCity(synced.recipientCity);
    setEditRecipientZone(synced.recipientZone);
    setEditRecipientArea(synced.recipientArea);
  };

  const handleUpazilaChangeInFix = (newUpzId: number) => {
    setEditUpazilaId(newUpzId);
    const synced = resolveCourierGeoForAddress({
      districtId: editDistrictId,
      upazilaId: newUpzId,
      streetAddress: editStreetAddress,
    });
    setEditPostCode(synced.postCode);
    setEditRecipientCity(synced.recipientCity);
    setEditRecipientZone(synced.recipientZone);
    setEditRecipientArea(synced.recipientArea);
  };

  const handleAutoSyncSingleInModal = () => {
    const synced = resolveCourierGeoForAddress({
      districtId: editDistrictId,
      upazilaId: editUpazilaId,
      streetAddress: editStreetAddress,
    });
    setEditPostCode(synced.postCode);
    setEditRecipientCity(synced.recipientCity);
    setEditRecipientZone(synced.recipientZone);
    setEditRecipientArea(synced.recipientArea);
  };

  const handleSaveFixedRow = async () => {
    if (!editingOrder?.orderNo || busyOrderNo) return;
    setEditError(null);
    setBusyOrderNo(editingOrder.orderNo);
    try {
      await onExecuteOperation({
        operation: 'update_order_courier_meta',
        orderNo: editingOrder.orderNo,
        districtId: editDistrictId,
        upazilaId: editUpazilaId,
        postCode: editPostCode,
        recipientCity: editRecipientCity,
        recipientZone: editRecipientZone,
        recipientArea: editRecipientArea,
        streetAddress: editStreetAddress,
        customerPhone: editCustomerPhone,
        pathaoStoreName: editStoreName,
        pathaoItemType: editItemType,
        totalWeightGrams: editWeightGrams,
        specialInstruction: editSpecialInstruction,
        bdPostServiceType: editBdPostServiceType,
        courierProvider: editCourierProvider,
        autoSyncGeo: false,
      });
      setEditingOrder(null);
      setSyncNotice(null);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'সংশোধন সংরক্ষণ করা যায়নি।');
    } finally {
      setBusyOrderNo(null);
    }
  };

  const handleAutoSyncAllOrders = async () => {
    if (syncingAll) return;
    const targetOrderNos = displayedRows.map((r: CourierPreviewRow) => r.orderNo);
    if (targetOrderNos.length === 0) {
      setSyncNotice({
        type: 'error',
        text: 'নির্বাচিত তারিখ/স্ট্যাটাস/কুরিয়ারে কোনো অর্ডার নেই — অটো-সিঙ্ক বন্ধ রাখা হলো (সব অর্ডার বদলে যাওয়া ঠেকাতে)।',
      });
      return;
    }
    setSyncNotice(null);
    setSyncingAll(true);
    try {
      await onExecuteOperation({
        operation: 'auto_sync_orders_geo',
        orderNos: targetOrderNos,
        overwriteExisting: true,
      });
    } catch (error) {
      setSyncNotice({
        type: 'error',
        text: error instanceof Error ? error.message : 'কুরিয়ার তথ্য সিঙ্ক করা যায়নি।',
      });
    } finally {
      setSyncingAll(false);
    }
  };

  const handleCopyCsv = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(csvContent);
        setCopiedNotice(true);
        if (copiedTimerRef.current !== null) {
          window.clearTimeout(copiedTimerRef.current);
        }
        copiedTimerRef.current = window.setTimeout(() => {
          setCopiedNotice(false);
          copiedTimerRef.current = null;
        }, 2500);
      } catch {
        setSyncNotice({
          type: 'error',
          text: 'ক্লিপবোর্ডে কপি করা যায়নি। CSV ডাউনলোড করুন।',
        });
      }
    }
  };

  const handleDownloadCsv = () => {
    if (typeof window === 'undefined') return;
    if (!outputRows.length) return;
    const blob = new Blob([csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', preview.filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const activeHeaders = getCourierFormatHeaders(format);
  const activeFormatMeta = FORMAT_OPTIONS.find((f) => f.key === format) ?? FORMAT_OPTIONS[0];

  const isCellFlagged = (
    header: string,
    missingFields: string[],
    value: string
  ): boolean => {
    if (missingFields.includes(header)) return true;
    const v = (value || '').trim();
    if (
      (header === 'RecipientCity(*)' ||
        header === 'RecipientZone(*)' ||
        header === 'RecipientName(*)' ||
        header === 'RecipientPhone(*)' ||
        header === 'RecipientAddress(*)' ||
        header === 'StoreName' ||
        header === 'Post_Code' ||
        header === 'District' ||
        header === 'Upazila_Thana' ||
        header === 'Sender_Address' ||
        header === 'Sender_Post_Code') &&
      !v
    ) {
      return true;
    }
    return false;
  };

  return (
    <div className="space-y-4 [&_input:not([type=checkbox])]:text-base [&_select]:text-base lg:[&_input:not([type=checkbox])]:text-sm lg:[&_select]:text-sm [&_h3+span_button]:min-h-[44px] [&_h3+span_button]:min-w-[44px]">
      {/* Top Workspace Control Deck — Single flat hairline container */}
      <div className="rounded-[var(--radius-md)] border border-border bg-surface">
        {/* Compact Header & Primary Export Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-ink shrink-0" aria-hidden="true" />
              <h3 className="text-[15px] font-semibold text-ink tracking-tight">
                {bn ? 'বাল্ক CSV এক্সপোর্ট' : 'Bulk CSV Export'}
              </h3>
              <FunctionInfoBadge
                locale={effectiveLocale}
                titleBn="মাল্টি-কুরিয়ার বাল্ক CSV এক্সপোর্ট"
                titleEn="Multi-Courier Bulk CSV Export"
                explanationBn="১) Pathao, Steadfast, BD Post, RedX, CarryBee, Paperfly, eCourier বা কাস্টম ফরম্যাট বেছে নিন। ২) অর্ডার যাচাই করে অসম্পূর্ণ ঘর এক ক্লিকে ঠিক বা অটো-সিঙ্ক করুন। ৩) সরাসরি কপি অথবা .CSV ডাউনলোড করুন।"
                explanationEn="1) Pick a courier template (default courier is pre-selected). 2) Review rows and fix any highlighted missing fields. 3) Copy CSV or download .CSV."
              />
            </div>
            <p className="text-xs text-muted">
              {bn
                ? 'কুরিয়ার পোর্টালে আপলোডের জন্য প্রস্তুত CSV। অভ্যন্তরীণ নোট ও ক্রয়মূল্য কখনো এক্সপোর্ট হয় না।'
                : 'Portal-ready CSV sheets for couriers. Private staff notes and cost prices are never exported.'}
            </p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleAutoSyncAllOrders()}
              disabled={syncingAll}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {syncingAll
                ? bn
                  ? 'সিঙ্ক হচ্ছে…'
                  : 'Syncing…'
                : bn
                ? `অটো-সিঙ্ক (${displayedRows.length})`
                : `Auto-Sync (${displayedRows.length})`}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!outputRows.length}
              onClick={() => void handleCopyCsv()}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {copiedNotice
                ? bn
                  ? 'কপি হয়েছে'
                  : 'Copied'
                : bn
                ? 'CSV কপি'
                : 'Copy CSV'}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!outputRows.length}
              className="max-w-full whitespace-normal break-all"
              onClick={handleDownloadCsv}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              ডাউনলোড .CSV ({outputRows.length} অর্ডার)
            </Button>
          </div>
        </div>

        {/* Clean Compact Template Switcher Strip */}
        <div className="border-b border-border px-4 py-2.5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
              {bn ? 'টেমপ্লেট' : 'Template'} · {activeFormatMeta.cols} {bn ? 'কলাম' : 'cols'}
            </span>
            {customBranchCouriers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                <span>{bn ? 'ব্রাঞ্চ:' : 'Branch:'}</span>
                {customBranchCouriers.map((cp) => (
                  <button
                    key={cp.slug}
                    type="button"
                    onClick={() => {
                      handleSelectFormat((cp.csvExportFormat as CourierBulkExportFormat) || 'generic');
                      setProviderFilter('manual');
                    }}
                    className="min-h-[30px] rounded-[var(--radius-sm)] border border-border bg-bg px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-surface transition cursor-pointer"
                  >
                    {bn ? cp.nameBn : cp.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            role="group"
            aria-label="Courier CSV format"
            className="flex min-w-0 flex-wrap items-center gap-1.5"
          >
            {FORMAT_OPTIONS.map((opt) => {
              const active = format === opt.key;
              const isDefault = opt.key === defaultBulkFormat;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectFormat(opt.key)}
                  aria-pressed={active}
                  title={opt.label}
                  className={`min-h-[38px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'border-brand/50 bg-brand/10 text-ink shadow-[inset_0_-2px_0_0_var(--color-brand,#0f766e)]'
                      : 'border-border/80 bg-bg/60 text-muted hover:text-ink hover:bg-bg'
                  }`}
                >
                  <span>{opt.shortLabel.replace(/\s*\([^)]+\)/, '')}</span>
                  <span className="text-[10px] font-mono tabular-nums opacity-70">{opt.cols}</span>
                  {isDefault && (
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                      • {bn ? 'ডিফল্ট' : 'Default'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Flat Hairline KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-border border-b border-border bg-bg/35">
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-muted">{bn ? 'ম্যাচড' : 'Matched'}</div>
            <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-ink">
              {preview.totalMatchedCount}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-muted">{bn ? 'প্রস্তুত' : 'Ready'}</div>
            <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {preview.readyCount}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-muted">{bn ? 'অসম্পূর্ণ' : 'Flagged'}</div>
            <div
              className={`mt-0.5 text-[15px] font-semibold tabular-nums ${
                preview.flaggedCount > 0 ? 'text-danger' : 'text-muted'
              }`}
            >
              {preview.flaggedCount}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-muted">{bn ? 'সিলেক্টেড' : 'Selected'}</div>
            <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-ink">
              {outputRows.length}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-muted">{bn ? 'ব্যাচ COD' : 'Batch COD'}</div>
            <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-ink">
              {formatPoishaToBdt(batchTotals.totalCodPoisha, effectiveLocale)}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-muted">{bn ? 'মোট ওজন' : 'Total Weight'}</div>
            <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-ink">
              {batchTotals.totalWeightKg.toFixed(2)} kg
            </div>
          </div>
        </div>

        {/* Conditional Prerequisite Quick-Fix Helper (Pathao StoreName or BD Post Sender) */}
        {needsPathaoStoreName && (
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {bn
                    ? 'Pathao CSV-এর জন্য StoreName সেট করা নেই — এটি পূরণ করলে সব সারি রেডি হবে।'
                    : 'Pathao StoreName is missing — set it below to clear StoreName warnings.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Input
                  value={storeNameOverride}
                  onChange={(e) => setStoreNameOverride(e.target.value)}
                  placeholder="e.g. Panchabindu Store"
                  className="max-w-xs"
                />
                {isSuperAdmin && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={savingDefaults || !storeNameOverride.trim()}
                    onClick={() => void handleSavePrerequisiteDefaults('pathao')}
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    {bn ? 'ডিফল্ট হিসেবে সেভ করুন' : 'Save Default'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {needsBdPostSender && (
          <div className="border-b border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {bn
                  ? 'ডাক বিভাগের (BD Post) ম্যানিফেস্টের জন্য প্রেরকের ঠিকানা ও ৪-সংখ্যার পোস্টকোড প্রয়োজন।'
                  : 'BD Post manifest requires sender address and 4-digit post code.'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
              <Input
                value={senderNameDraft}
                onChange={(e) => setSenderNameDraft(e.target.value)}
                placeholder={bn ? 'প্রেরকের নাম' : 'Sender Name'}
              />
              <Input
                value={senderPhoneDraft}
                onChange={(e) => setSenderPhoneDraft(e.target.value)}
                placeholder="01XXXXXXXXX"
              />
              <Input
                value={senderAddressDraft}
                onChange={(e) => setSenderAddressDraft(e.target.value)}
                placeholder={bn ? 'প্রেরকের পূর্ণ ঠিকানা' : 'Sender Full Address'}
              />
              <div className="flex items-center gap-2">
                <Input
                  value={senderPostCodeDraft}
                  onChange={(e) => setSenderPostCodeDraft(e.target.value)}
                  placeholder={bn ? 'পোস্টকোড (যেমন 1209)' : 'Post Code (1209)'}
                  maxLength={4}
                />
                {isSuperAdmin && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={savingDefaults}
                    onClick={() => void handleSavePrerequisiteDefaults('bd_post')}
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    {bn ? 'সেভ' : 'Save'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {syncNotice && (
          <div
            role="status"
            className={`border-b border-border px-4 py-2.5 text-xs font-medium ${
              syncNotice.type === 'error'
                ? 'bg-danger/10 text-danger'
                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {syncNotice.text}
          </div>
        )}

        {/* Filter Bar */}
        <div className="p-4 space-y-3">
          <div
            className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
              compact ? 'lg:grid-cols-6' : 'lg:grid-cols-12'
            }`}
          >
            <div className={compact ? 'lg:col-span-3' : 'lg:col-span-2'}>
              <label
                htmlFor={`${idPrefix}-from-date`}
                className="mb-1 block text-[11px] font-medium text-muted"
              >
                {bn ? 'শুরুর তারিখ' : 'From Date'}
              </label>
              <Input
                id={`${idPrefix}-from-date`}
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>

            <div className={compact ? 'lg:col-span-3' : 'lg:col-span-2'}>
              <label
                htmlFor={`${idPrefix}-to-date`}
                className="mb-1 block text-[11px] font-medium text-muted"
              >
                {bn ? 'শেষ তারিখ' : 'To Date'}
              </label>
              <Input
                id={`${idPrefix}-to-date`}
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>

            {format === 'pathao' && (
              <div className={compact ? 'lg:col-span-2' : 'lg:col-span-3'}>
                <label
                  htmlFor={`${idPrefix}-store-name`}
                  className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted"
                >
                  <span>Pathao StoreName</span>
                  <InfoTooltip termKey="pathao_store_name" />
                </label>
                <Input
                  id={`${idPrefix}-store-name`}
                  value={storeNameOverride}
                  onChange={(e) => setStoreNameOverride(e.target.value)}
                  placeholder="e.g. Panchabindu Store"
                />
              </div>
            )}

            <div className={compact ? 'sm:col-span-2 lg:col-span-2' : format === 'pathao' ? 'lg:col-span-2' : 'lg:col-span-3'}>
              <label
                htmlFor={`${idPrefix}-courier-filter`}
                className="mb-1 block text-[11px] font-medium text-muted"
              >
                {bn ? 'কুরিয়ার ফিল্টার' : 'Courier Filter'}
              </label>
              <select
                id={`${idPrefix}-courier-filter`}
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value as CourierProvider | 'all')}
                className="w-full min-h-[44px] px-3 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
              >
                <option value="all">{bn ? 'সব কুরিয়ার (All)' : 'All Couriers'}</option>
                <option value="pathao">Pathao Courier</option>
                <option value="steadfast">Steadfast Courier</option>
                <option value="bd_post">Bangladesh Post</option>
                <option value="redx">RedX</option>
                <option value="carrybee">CarryBee</option>
                <option value="paperfly">Paperfly</option>
                <option value="ecourier">eCourier</option>
                <option value="manual">{bn ? 'কাস্টম / ব্রাঞ্চ কুরিয়ার' : 'Custom / Branch Courier'}</option>
              </select>
            </div>

            <div className={compact ? 'sm:col-span-2 lg:col-span-4' : format === 'pathao' ? 'lg:col-span-3' : 'lg:col-span-5'}>
              <label
                htmlFor={`${idPrefix}-search-orders`}
                className="mb-1 block text-[11px] font-medium text-muted"
              >
                {bn ? 'অর্ডার / ফোন / এলাকা খুঁজুন' : 'Search order, phone, area'}
              </label>
              <div className="relative">
                <Input
                  id={`${idPrefix}-search-orders`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={bn ? 'Order #, নাম, ফোন, পোস্টকোড…' : 'Order #, name, phone, postcode…'}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="অনুসন্ধান মুছুন"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-xs text-muted hover:text-ink cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Status Scope (compact selector + expandable checkboxes) & Export Options */}
          <div className="space-y-2 border-t border-border pt-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-expanded={statusMenuOpen}
                  onClick={() => setStatusMenuOpen((open) => !open)}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface transition cursor-pointer"
                >
                  <span className="text-muted">{bn ? 'স্ট্যাটাস:' : 'Status:'}</span>
                  <span>
                    {selectedStatuses.length === ALL_STATUSES.length
                      ? bn
                        ? `সব স্ট্যাটাস (${selectedStatuses.length})`
                        : `All (${selectedStatuses.length})`
                      : selectedStatuses.length === 0
                      ? bn
                        ? 'সব স্ট্যাটাস'
                        : 'Any'
                      : `${selectedStatuses.length} ${bn ? 'টি নির্বাচিত' : 'selected'}`}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-muted transition-transform ${statusMenuOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStatuses(ALL_STATUSES.map((s) => s.value))}
                  className="min-h-[36px] px-1.5 text-[11px] underline text-muted hover:text-ink cursor-pointer"
                >
                  {bn ? 'সব' : 'All'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStatuses(['confirmed', 'packed'])}
                  className="min-h-[36px] px-1.5 text-[11px] underline text-muted hover:text-ink cursor-pointer"
                >
                  {bn ? 'ডিফল্ট' : 'Default'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showOnlyFlagged}
                    onChange={(e) => setShowOnlyFlagged(e.target.checked)}
                    className="h-4 w-4 accent-danger"
                  />
                  <span className="font-medium text-danger">
                    {bn
                      ? `শুধু অসম্পূর্ণ (${preview.flaggedCount})`
                      : `Only flagged (${preview.flaggedCount})`}
                  </span>
                </label>

                <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={forceIncludeFlagged}
                    onChange={(e) => setForceIncludeFlagged(e.target.checked)}
                    className="h-4 w-4 accent-ink"
                  />
                  <span className="text-muted">
                    {bn ? 'অসম্পূর্ণ সারি সহ এক্সপোর্ট' : 'Force export flagged'}
                  </span>
                </label>
              </div>
            </div>

            {statusMenuOpen && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-[var(--radius-sm)] border border-border bg-bg/60 p-3">
                {ALL_STATUSES.map((st) => {
                  const active = selectedStatuses.includes(st.value);
                  return (
                    <label
                      key={st.value}
                      className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleStatus(st.value)}
                        className="h-4 w-4 accent-ink"
                      />
                      <span className={active ? 'font-medium text-ink' : 'text-muted'}>
                        {st.labelBn}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Spreadsheet Preview Table */}
      <div className="rounded-[var(--radius-md)] border border-border bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-bg/60 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-ink">
              {activeFormatMeta.label} — {displayedRows.length}{' '}
              {bn ? 'রো' : 'rows'}
            </span>
            <InfoTooltip termKey="pathao_city_zone" />
            {displayedRows.length > 0 && (
              <div className="flex items-center gap-2 text-[11px] border-l border-border pl-3">
                <button
                  type="button"
                  onClick={selectAllVisible}
                  className="underline text-muted hover:text-ink cursor-pointer"
                >
                  {bn ? 'সব সিলেক্ট' : 'Select all'}
                </button>
                <button
                  type="button"
                  onClick={selectReadyVisibleOnly}
                  className="underline text-muted hover:text-ink cursor-pointer"
                >
                  {bn ? 'শুধু রেডি' : 'Ready only'}
                </button>
                <button
                  type="button"
                  onClick={clearVisibleSelection}
                  className="underline text-muted hover:text-ink cursor-pointer"
                >
                  {bn ? 'আনসিলেক্ট' : 'Clear'}
                </button>
              </div>
            )}
          </div>

          {preview.flaggedCount > 0 && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-danger">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {bn
                  ? `${preview.flaggedCount}টি সারিতে তথ্য বাকি — লাল ঘরে ক্লিক করে ঠিক করুন`
                  : `${preview.flaggedCount} rows need fields — click any red cell to fix`}
              </span>
            </div>
          )}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label={
            bn ? 'কুরিয়ার বাল্ক CSV প্রিভিউ টেবিল' : 'Courier bulk CSV preview table'
          }
          className="overflow-x-auto"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-bg text-[11px] font-semibold text-muted">
                <th className="sticky left-0 z-20 bg-bg border-r border-border px-2.5 py-2.5 text-center w-10 min-w-[40px]">
                  <span className="sr-only">{bn ? 'সিলেক্ট' : 'Select'}</span>
                </th>
                <th className="sticky left-10 z-20 bg-bg border-r border-border px-2 py-2.5 text-center w-9 min-w-[36px]">#</th>
                <th className="sticky left-[76px] z-20 bg-bg border-r border-border px-3 py-2.5 whitespace-nowrap shadow-[1px_0_0_0_var(--color-border,#e2e8f0)]">
                  {bn ? 'অবস্থা / অ্যাকশন' : 'Status / Action'}
                </th>
                {activeHeaders.map((header) => (
                  <th
                    key={header}
                    className="whitespace-nowrap border-r border-border px-3 py-2.5 font-mono text-ink"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {displayedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeHeaders.length + 3}
                    className="px-4 py-10 text-center text-xs text-muted space-y-3"
                  >
                    <p>
                      {bn
                        ? 'নির্বাচিত তারিখ, স্ট্যাটাস বা কুরিয়ারে কোনো অর্ডার পাওয়া যায়নি।'
                        : 'No orders match the current date, status, or courier filters.'}
                    </p>
                    <Button size="sm" variant="outline" onClick={handleResetFilters}>
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {bn ? 'ফিল্টার রিসেট' : 'Reset filters'}
                    </Button>
                  </td>
                </tr>
              ) : (
                displayedRows.map((row: CourierPreviewRow, idx: number) => {
                  const activeRecord = row.values;
                  const missingForFormat = row.missingCellKeys;
                  const rowHasError = !row.isReady;
                  const isChecked = !deselectedOrderNos.has(row.orderNo);
                  const stickyCellBg = !isChecked
                    ? 'bg-bg'
                    : rowHasError
                    ? 'bg-rose-50 dark:bg-rose-950/60'
                    : 'bg-surface';

                  return (
                    <tr
                      key={row.orderNo}
                      className={
                        !isChecked
                          ? 'opacity-50 bg-bg/30'
                          : rowHasError
                          ? 'bg-danger/5 hover:bg-danger/10'
                          : 'hover:bg-bg/60'
                      }
                    >
                      <td className={`sticky left-0 z-10 ${stickyCellBg} border-r border-border px-2.5 py-2 text-center w-10 min-w-[40px]`}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleRowSelection(row.orderNo)}
                          aria-label={`${bn ? 'এক্সপোর্টে রাখুন' : 'Include in export'} ${row.orderNo}`}
                          className="h-4 w-4 cursor-pointer accent-ink"
                        />
                      </td>
                      <td className={`sticky left-10 z-10 ${stickyCellBg} border-r border-border px-2 py-2 text-center font-mono text-[11px] tabular-nums text-muted w-9 min-w-[36px]`}>
                        {idx + 1}
                      </td>
                      <td className={`sticky left-[76px] z-10 ${stickyCellBg} whitespace-nowrap border-r border-border px-3 py-1.5 shadow-[1px_0_0_0_var(--color-border,#e2e8f0)]`}>
                        <div className="flex items-center gap-2">
                          {rowHasError ? (
                            <span
                              title={row.missingFields.map((m) => m.labelBn).join(', ')}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-danger"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                              {bn ? `বাকি (${missingForFormat.length})` : `Missing (${missingForFormat.length})`}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {bn ? 'রেডি' : 'Ready'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => openFixRowModal(row.orderNo)}
                            aria-label={`ঠিক করুন — কুরিয়ার তথ্য ${row.orderNo}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-[var(--radius-sm)] border border-border bg-bg px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-ink hover:text-bg transition cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" aria-hidden="true" />
                            {bn ? 'ঠিক করুন' : 'Fix'}
                          </button>
                          {onOpenOrderEditor && (
                            <button
                              type="button"
                              onClick={() => onOpenOrderEditor(row.orderNo)}
                              className="text-[11px] underline text-muted hover:text-ink cursor-pointer"
                            >
                              {bn ? 'অর্ডার' : 'Order'}
                            </button>
                          )}
                        </div>
                      </td>

                      {activeHeaders.map((header: string) => {
                        const val = activeRecord[header] ?? '';
                        const cellRed = isCellFlagged(header, missingForFormat, val);
                        return (
                          <td
                            key={header}
                            className={`cursor-pointer border-r border-border px-3 py-1.5 font-mono text-xs transition ${
                              cellRed
                                ? 'bg-danger/15 font-semibold text-danger ring-1 ring-inset ring-danger/50'
                                : 'text-ink'
                            }`}
                            title={
                              cellRed
                                ? `${header} মিসিং বা অসম্পূর্ণ — ক্লিক করে ঠিক করুন`
                                : val
                            }
                          >
                            <button
                              type="button"
                              onClick={() => openFixRowModal(row.orderNo)}
                              aria-label={`${header}: ${val || 'Missing'} — ${row.orderNo}`}
                              className="min-h-[36px] w-full text-left cursor-pointer"
                            >
                              {cellRed ? (
                                <span className="inline-flex items-center gap-1">
                                  <span>{val || 'MISSING'}</span>
                                </span>
                              ) : (
                                <span className="line-clamp-1 max-w-[220px]">{val}</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Fix Courier & Geo Sheet */}
      <ResponsiveSheet
        open={Boolean(editingOrder)}
        onOpenChange={(open) => {
          if (!open) setEditingOrder(null);
        }}
        title={
          editingOrder
            ? `${bn ? 'কুরিয়ার ও এরিয়া সংশোধন' : 'Fix Courier & Geo'} — #${editingOrder.orderNo}`
            : bn
            ? 'কুরিয়ার তথ্য সংশোধন'
            : 'Edit Courier Info'
        }
      >
        {editingOrder && (
          <div className="space-y-4 text-xs">
            {editError && (
              <p
                role="alert"
                className="rounded-[var(--radius-md)] border border-danger/40 bg-danger/10 p-3 font-semibold text-ink"
              >
                {editError}
              </p>
            )}
            {editingOrder.courierReadiness && !editingOrder.courierReadiness.isReady && (
              <div className="rounded-[var(--radius-sm)] border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
                <div className="font-semibold">
                  {editingOrder.courierReadiness.summaryBn}
                </div>
                <div className="mt-1 text-ink/80">
                  {bn
                    ? 'জেলা/উপজেলা নির্বাচন করলে পোস্টকোড, City ও Zone স্বয়ংক্রিয়ভাবে পূরণ হবে।'
                    : 'Selecting District and Upazila automatically populates Post Code, City, and Zone.'}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <div className="text-xs font-semibold text-ink">
                {editingOrder.customerName} ({editingOrder.customerPhone})
              </div>
              <Button size="sm" variant="secondary" onClick={handleAutoSyncSingleInModal}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {bn ? 'এরিয়া অটো-সিঙ্ক' : 'Auto-Sync Geo'}
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${idPrefix}-fix-district`}
                  className="mb-1 block text-xs font-semibold"
                >
                  {bn ? 'জেলা (64 Districts)' : 'District (64)'}
                </label>
                <select
                  id={`${idPrefix}-fix-district`}
                  value={editDistrictId}
                  onChange={(e) => handleDistrictChangeInFix(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
                >
                  {BD_DISTRICTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name_bn} ({d.name_en})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-upazila`}
                  className="mb-1 block text-xs font-semibold"
                >
                  {bn ? 'উপজেলা / থানা' : 'Upazila / Thana'}
                </label>
                <select
                  id={`${idPrefix}-fix-upazila`}
                  value={editUpazilaId}
                  onChange={(e) => handleUpazilaChangeInFix(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
                >
                  {getThanasByDistrict(editDistrictId).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name_bn} ({u.name_en})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-postcode`}
                  className="mb-1 flex items-center gap-1 text-xs font-semibold"
                >
                  <span>{bn ? '৪-সংখ্যার পোস্টকোড' : '4-Digit Post Code'}</span>
                  <InfoTooltip termKey="post_code" />
                </label>
                <Input
                  id={`${idPrefix}-fix-postcode`}
                  value={editPostCode}
                  onChange={(e) => setEditPostCode(e.target.value)}
                  placeholder="1209"
                  maxLength={4}
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-city`}
                  className="mb-1 flex items-center gap-1 text-xs font-semibold"
                >
                  <span>RecipientCity(*)</span>
                  <InfoTooltip termKey="pathao_city_zone" />
                </label>
                <Input
                  id={`${idPrefix}-fix-city`}
                  value={editRecipientCity}
                  onChange={(e) => setEditRecipientCity(e.target.value)}
                  placeholder="Dhaka"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-zone`}
                  className="mb-1 block text-xs font-semibold"
                >
                  RecipientZone(*)
                </label>
                <Input
                  id={`${idPrefix}-fix-zone`}
                  value={editRecipientZone}
                  onChange={(e) => setEditRecipientZone(e.target.value)}
                  placeholder="Dhanmondi / Savar"
                  list="pathao-zone-suggestions"
                />
                <datalist id="pathao-zone-suggestions">
                  {getPathaoZonesForDistrict(editDistrictId).map((z) => (
                    <option key={z} value={z} />
                  ))}
                </datalist>
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-area`}
                  className="mb-1 block text-xs font-semibold"
                >
                  RecipientArea
                </label>
                <Input
                  id={`${idPrefix}-fix-area`}
                  value={editRecipientArea}
                  onChange={(e) => setEditRecipientArea(e.target.value)}
                  placeholder="Road 27 / Sector 7"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor={`${idPrefix}-fix-address`}
                  className="mb-1 block text-xs font-semibold"
                >
                  {bn ? 'বিস্তারিত ঠিকানা (কমপক্ষে ১০ অক্ষর)' : 'Full Delivery Address (min 10 chars)'}
                </label>
                <Input
                  id={`${idPrefix}-fix-address`}
                  value={editStreetAddress}
                  onChange={(e) => setEditStreetAddress(e.target.value)}
                  placeholder="বাসা/হোল্ডিং, রোড, গ্রাম/মহল্লা, ল্যান্ডমার্ক…"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-phone`}
                  className="mb-1 block text-xs font-semibold"
                >
                  {bn ? 'গ্রাহকের ফোন (১১ ডিজিট)' : 'Recipient Phone (11 digits)'}
                </label>
                <Input
                  id={`${idPrefix}-fix-phone`}
                  value={editCustomerPhone}
                  onChange={(e) => setEditCustomerPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-store-name`}
                  className="mb-1 flex items-center gap-1 text-xs font-semibold"
                >
                  <span>Pathao StoreName</span>
                  <InfoTooltip termKey="pathao_store_name" />
                </label>
                <Input
                  id={`${idPrefix}-fix-store-name`}
                  value={editStoreName}
                  onChange={(e) => setEditStoreName(e.target.value)}
                  placeholder="Panchabindu Store"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-weight`}
                  className="mb-1 flex items-center gap-1 text-xs font-semibold"
                >
                  <span>{bn ? 'পার্সেল ওজন (গ্রাম)' : 'Parcel Weight (Grams)'}</span>
                  <InfoTooltip termKey="item_weight" />
                </label>
                <Input
                  id={`${idPrefix}-fix-weight`}
                  type="number"
                  min={100}
                  step={50}
                  value={editWeightGrams}
                  onChange={(e) =>
                    setEditWeightGrams(Math.max(100, Number(e.target.value) || 500))
                  }
                />
                <span className="mt-0.5 block text-[10px] text-muted tabular-nums">
                  CSV: {(Math.max(100, editWeightGrams) / 1000).toFixed(2)} kg
                </span>
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-fix-courier`}
                  className="mb-1 block text-xs font-semibold"
                >
                  {bn ? 'কুরিয়ার ও BD Post টাইপ' : 'Courier & BD Post Type'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    id={`${idPrefix}-fix-courier`}
                    aria-label="কুরিয়ার সার্ভিস"
                    value={editCourierProvider}
                    onChange={(e) =>
                      setEditCourierProvider(e.target.value as CourierProvider)
                    }
                    className="w-full min-h-[44px] px-2.5 py-1.5 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
                  >
                    <option value="pathao">Pathao</option>
                    <option value="steadfast">Steadfast</option>
                    <option value="bd_post">BD Post</option>
                    <option value="redx">RedX</option>
                    <option value="carrybee">CarryBee</option>
                    <option value="paperfly">Paperfly</option>
                    <option value="ecourier">eCourier</option>
                    <option value="manual">Custom Courier</option>
                  </select>
                  <select
                    id={`${idPrefix}-fix-bdpost`}
                    aria-label="BD Post সার্ভিস টাইপ"
                    value={editBdPostServiceType}
                    onChange={(e) =>
                      setEditBdPostServiceType(normalizeBdPostServiceType(e.target.value))
                    }
                    className="w-full min-h-[44px] px-2.5 py-1.5 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
                  >
                    <option value="VPP_PARCEL">VPP / COD</option>
                    <option value="GEP">GEP</option>
                    <option value="EMS_DAK">EMS</option>
                    <option value="REGISTERED_PARCEL">Registered</option>
                  </select>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor={`${idPrefix}-fix-instruction`}
                  className="mb-1 block text-xs font-semibold"
                >
                  {bn ? 'ডেলিভারি নোট / SpecialInstruction' : 'Delivery Note / SpecialInstruction'}
                </label>
                <Input
                  id={`${idPrefix}-fix-instruction`}
                  value={editSpecialInstruction}
                  onChange={(e) => setEditSpecialInstruction(e.target.value)}
                  placeholder="ডেলিভারির আগে কল দিন / ভঙ্গুর পণ্য…"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
              <Button variant="secondary" onClick={() => setEditingOrder(null)}>
                {bn ? 'বাতিল' : 'Cancel'}
              </Button>
              <Button
                variant="primary"
                onClick={() => void handleSaveFixedRow()}
                disabled={busyOrderNo === editingOrder.orderNo}
              >
                {busyOrderNo === editingOrder.orderNo
                  ? bn
                    ? 'সংরক্ষণ হচ্ছে…'
                    : 'Saving…'
                  : bn
                  ? 'সংরক্ষণ ও সিঙ্ক করুন'
                  : 'Save & Sync'}
              </Button>
            </div>
          </div>
        )}
      </ResponsiveSheet>
    </div>
  );
}
