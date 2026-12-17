'use client';

import React, { useState, useMemo, useId, useEffect, useRef } from 'react';
import {
  Package,
  Plus,
  Edit2,
  Trash2,
  Search,
  Layers,
  TrendingUp,
  X,
  Archive,
  Globe,
  Boxes,
  PackageCheck,
  PackageX,
  AlertTriangle,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import { focusTargetAttr } from './admin-deep-link';
import { CatalogImportPanel } from './catalog-import-panel';
import { CatalogIntakePanel } from '@/components/shared/catalog-intake-panel';
import { WeightUnitInput } from '@/components/shared/weight-unit-input';
import {
  buildSaveFeedback,
  describeStorefrontVisibility,
  isVisibleOnStorefront,
} from '@/lib/admin/product-visibility';
import { formatIntakeDate } from '@/lib/catalog/product-intake';
import { UNIT_GROUPS, salesUnitDisplay, salesUnitOption } from '@/lib/catalog/sales-unit-display';
import type { SalesUnit } from '@/lib/storefront/sales-unit';
import { StudioReviews } from './product-studio-reviews';
import {
  describeVariantAxes,
  summarizeProductStock,
  summarizeVariantStock,
  countStockAlerts,
  variantStockLabel,
} from '@/lib/admin/variant-stock';
import type { InternalProductRecord, CategoryRecord } from '@/lib/db/repository';
import type { VendorProfileRecord, DistrictRateOverrideRecord } from '@/lib/admin/phase4b-service';
import type { OrderGridRowDTO } from '@/types/domain';
import type { ModeratedReviewItemDTO } from '@/lib/admin/phase6-service';
import { formatPoishaToBdt, parseTakaStringToPoisha } from '@/lib/money';
import { productCommissionBp, productMarginPoisha } from '@/lib/admin/product-commission';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { useLocaleStore } from '@/store/use-locale-store';
import { FunctionInfoBadge, SaveProgress } from '../ui/primitives';

interface EnrichedOrderRow extends Partial<OrderGridRowDTO> {
  items?: Array<{
    productId: string;
    variantId: string;
    productNameBn: string;
    variantTitleBn: string;
    publicSku: string;
    quantity: number;
    unitSalePricePoisha: number;
    lineSubtotalPoisha: number;
  }>;
}

const STUDIO_TABS = [
  ['overview', 'প্রোডাক্ট ওভারভিউ', 'Product Overview'],
  ['products', 'সকল পণ্য', 'All Products'],
  ['categories', 'ক্যাটাগরি ম্যানেজমেন্ট', 'Category Management'],
  ['reviews', 'পণ্যের রিভিউ', 'Product Reviews'],
  ['connectivity', 'ক্যাটালগ স্বাস্থ্য', 'Catalog Health'],
] as const;

type StudioTab = (typeof STUDIO_TABS)[number][0];

interface ProductStudioPanelProps {
  products: InternalProductRecord[];
  categories: CategoryRecord[];
  vendors: VendorProfileRecord[];
  orders?: EnrichedOrderRow[];
  districtRates?: DistrictRateOverrideRecord[];
  moderatedReviews?: ModeratedReviewItemDTO[];
  canModerateReviews?: boolean;
  onRefresh: () => Promise<void>;
  currentUserId: string;
  userRole: string;
  locale?: 'bn' | 'en';
  initialTab?: StudioTab;
  initialStockAlertFilter?: boolean;
  initialStockMode?: 'low_stock' | 'out_of_stock';
  initialStatusFilter?: 'draft' | 'published' | 'archived';
  focusedProductId?: string | null;
  focusedVariantId?: string | null;
  deepLinkNonce?: number;
  onConsumeDeepLink?: () => void;
}

interface VariantFormData {
  variantId?: string;
  internalVendorSku: string;
  publicSku: string;
  titleBn: string;
  titleEn: string;
  weightGrams: number;
  stockOnHand: number;
  supplierCostBdt: number;
  supplierProfitBdt: number;
  platformMarginBdt: number;
  regularPriceBdt: string;
  offerPriceBdt: string;
  imageUrl: string;
  size: string;
  color: string;
  attributes: Record<string, string>;
}

interface ProductFormData {
  productId?: string;
  vendorId: string;
  commissionPercent: string;
  categoryId: string;
  nameBn: string;
  nameEn: string;
  descriptionBn: string;
  descriptionEn: string;
  isFeatured: boolean;
  isFreeDelivery: boolean;
  requiresAdvanceCourierCharge?: boolean;
  customAdvanceDepositPoisha?: number;
  lowStockThreshold: number;
  salesUnit: SalesUnit | '';
  salesUnitLabel: string;
  leadTimeDays: number;
  status: 'active' | 'draft' | 'archived';
  images: string[];
  specs: Array<{ labelBn: string; labelEn: string; valueBn: string; valueEn: string }>;
  variants: VariantFormData[];
}

const DEFAULT_VARIANT: VariantFormData = {
  internalVendorSku: '',
  publicSku: '',
  titleBn: 'স্ট্যান্ডার্ড ভ্যারিয়েন্ট',
  titleEn: 'Standard Variant',
  weightGrams: 500,
  stockOnHand: 0,
  supplierCostBdt: 0,
  supplierProfitBdt: 0,
  platformMarginBdt: 0,
  regularPriceBdt: '',
  offerPriceBdt: '',
  imageUrl: '',
  size: '',
  color: '',
  attributes: {},
};

const INPUT_CLASS =
  'w-full rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base text-ink transition-colors focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15 lg:text-xs';

const VARIANT_INPUT_CLASS =
  'w-full rounded-[var(--radius-md)] border border-border bg-bg px-2.5 py-1.5 text-base text-ink transition-colors focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15 lg:text-xs';

/** A variant card in the editor: soft card, clear header, calm section blocks. */
const VARIANT_CARD_CLASS =
  'rounded-[var(--radius-lg)] border border-border bg-bg p-4 shadow-[var(--shadow-xs)] space-y-3';

export function ProductManagementStudioPanel({
  products,
  categories,
  vendors,
  moderatedReviews = [],
  canModerateReviews: serverCanModerateReviews,
  onRefresh,
  userRole,
  locale: propLocale,
  initialTab = 'overview',
  initialStockAlertFilter = false,
  initialStockMode,
  initialStatusFilter,
  focusedProductId = null,
  focusedVariantId = null,
  deepLinkNonce = 0,
  onConsumeDeepLink,
}: ProductStudioPanelProps) {
  const idPrefix = useId();
  const storeLocale = useLocaleStore((s) => s.adminLocale);
  const locale = propLocale ?? storeLocale ?? 'en';
  const isBn = locale === 'bn';
  const isSuperAdmin = userRole === 'super_admin';
  const canModerateReviews = serverCanModerateReviews ?? isSuperAdmin;

  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab);
  const [reviewProductId, setReviewProductId] = useState('all');
  const [healthFilter, setHealthFilter] = useState<'issues' | 'all'>('issues');
  const [moderatingReviewId, setModeratingReviewId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedVendorFilter, setSelectedVendorFilter] = useState<string>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>(initialStatusFilter ?? 'all');
  const [stockAlertFilter, setStockAlertFilter] = useState(initialStockAlertFilter);
  const [stockModeFilter, setStockModeFilter] = useState<'all' | 'low_stock' | 'out_of_stock'>(
    initialStockMode ?? 'all'
  );
  const handledDeepLinkRef = useRef<string>('');
  const consumeDeepLinkRef = useRef(onConsumeDeepLink);
  consumeDeepLinkRef.current = onConsumeDeepLink;

  // Feedback banner
  const [feedbackMsg, setFeedbackMsg] = useState<{
    type: 'success' | 'error';
    text: string;
    /** Draft/archived saves are technically fine but invisible on the website. */
    tone?: 'warning';
    /** Offer a one-click publish right inside the notice. */
    publishProductId?: string;
  } | null>(null);
  const [publishingProductId, setPublishingProductId] = useState<string | null>(null);

  // Editor Drawer State
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductFormData | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [imageUrlsDraft, setImageUrlsDraft] = useState('');
  const [stagedImages, setStagedImages] = useState<
    Array<{ assetId: string; productId: string; variantId: string | null; previewUrl: string }>
  >([]);
  // Bulk upload queue: one entry per picked file, kept until it succeeds
  // (auto-approved or staged) — failures stay visible with their reason.
  const [uploadQueue, setUploadQueue] = useState<
    Array<{ id: number; name: string; variantId: string | null; status: 'uploading' | 'error'; message?: string }>
  >([]);
  const uploadSeq = useRef(0);
  const isUploading = uploadQueue.some((entry) => entry.status === 'uploading');
  const mediaBusy = isUploading || isApproving;
  const uploadController = useRef<AbortController | null>(null);
  useEffect(() => () => uploadController.current?.abort(), []);

  // Product linkage inspector state
  const [inspectProduct, setInspectProduct] = useState<InternalProductRecord | null>(null);

  // Archive Confirmation Modal State
  const [archiveTarget, setArchiveTarget] = useState<InternalProductRecord | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);

  // Category Editor Modal State
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isSavingCategory, setIsSavingCategory] = useState(false);
  const [isUploadingCategory, setIsUploadingCategory] = useState(false);
  const [categoryUploadNotice, setCategoryUploadNotice] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [categoryFormData, setCategoryFormData] = useState({
    id: '',
    nameBn: '',
    nameEn: '',
    descriptionBn: '',
    descriptionEn: '',
    iconName: 'Package',
    imageUrl: '',
    sortOrder: 1,
    isActive: true,
  });

  // Measure sticky preview banner height so no modal or drawer clips under it
  const anyStudioDialogOpen =
    isEditorOpen || Boolean(inspectProduct) || isCategoryModalOpen || Boolean(archiveTarget);
  const [bannerOffsetPx, setBannerOffsetPx] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !anyStudioDialogOpen) return undefined;
    const measureBanner = () => {
      const banner = document.querySelector('body > [role="status"]') as HTMLElement | null;
      if (!banner) {
        setBannerOffsetPx(0);
        return;
      }
      const rect = banner.getBoundingClientRect();
      const visibleBottom = Math.max(0, Math.min(Math.ceil(rect.height), Math.ceil(rect.bottom)));
      setBannerOffsetPx(visibleBottom);
    };
    measureBanner();
    window.addEventListener('resize', measureBanner);
    window.addEventListener('scroll', measureBanner, { passive: true });
    return () => {
      window.removeEventListener('resize', measureBanner);
      window.removeEventListener('scroll', measureBanner);
    };
  }, [anyStudioDialogOpen]);

  // Escape closes top-most open dialog
  useEffect(() => {
    if (!anyStudioDialogOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (archiveTarget && !isArchiving) setArchiveTarget(null);
      else if (isCategoryModalOpen && !isSavingCategory && !isUploadingCategory) setIsCategoryModalOpen(false);
      else if (inspectProduct) setInspectProduct(null);
      else if (isEditorOpen && !isSaving) setIsEditorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    anyStudioDialogOpen,
    archiveTarget,
    isArchiving,
    isCategoryModalOpen,
    isSavingCategory,
    isUploadingCategory,
    inspectProduct,
    isEditorOpen,
    isSaving,
  ]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategoryFilter !== 'all' ||
    selectedVendorFilter !== 'all' ||
    selectedStatusFilter !== 'all' ||
    stockAlertFilter ||
    stockModeFilter !== 'all';

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategoryFilter('all');
    setSelectedVendorFilter('all');
    setSelectedStatusFilter('all');
    setStockAlertFilter(false);
    setStockModeFilter('all');
  };

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCategoryFilter !== 'all' && p.categoryId !== selectedCategoryFilter) return false;
      if (selectedVendorFilter !== 'all' && p.vendorId !== selectedVendorFilter) return false;
      if (selectedStatusFilter !== 'all' && p.status !== selectedStatusFilter) return false;
      if (stockModeFilter === 'out_of_stock') {
        const hasOut = p.variants.some((v) => v.stockAvailable <= 0);
        if (!hasOut) return false;
      } else if (stockModeFilter === 'low_stock') {
        const threshold = p.lowStockThreshold ?? 5;
        const hasLow = p.variants.some((v) => v.stockAvailable > 0 && v.stockAvailable <= threshold);
        if (!hasLow) return false;
      } else if (stockAlertFilter && !countStockAlerts([p])) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = p.nameBn.toLowerCase().includes(q) || p.nameEn.toLowerCase().includes(q);
        const matchSku = p.variants.some(
          (v) =>
            v.publicSku.toLowerCase().includes(q) ||
            v.internalVendorSku?.toLowerCase().includes(q)
        );
        if (!matchName && !matchSku) return false;
      }
      return true;
    });
  }, [products, selectedCategoryFilter, selectedVendorFilter, selectedStatusFilter, searchQuery, stockAlertFilter, stockModeFilter]);

  // Storefront coverage at a glance: a draft product simply never reaches /api/storefront.
  const storefrontVisibilitySummary = useMemo(() => {
    const live = products.filter((p) => isVisibleOnStorefront(p.status)).length;
    const drafts = products.filter((p) => p.status === 'draft').length;
    return { live, drafts, total: products.length };
  }, [products]);

  const reviewPending = moderatedReviews.filter((review) => review.moderationStatus === 'pending').length;
  const reviewedProductIds = new Set(moderatedReviews.map((review) => review.productId));
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const vendorById = useMemo(() => new Map(vendors.map((vendor) => [vendor.vendorId, vendor])), [vendors]);
  const catalogHealth = products.filter((product) => product.status !== 'archived').map((product) => {
    const category = categoryById.get(product.categoryId);
    const vendor = vendorById.get(product.vendorId);
    const issues = [
      !category || !category.isActive ? (isBn ? 'ক্যাটাগরি নেই বা নিষ্ক্রিয়' : 'Category missing or inactive') : '',
      !vendor || vendor.status !== 'active' ? (isBn ? 'সক্রিয় ভেন্ডর পাওয়া যায়নি' : 'Active vendor not visible') : '',
      !product.images.length ? (isBn ? 'পণ্যের ছবি নেই' : 'No product image') : '',
      !product.variants.length ? (isBn ? 'বিক্রির কোনো অপশন নেই' : 'No sellable option') : '',
      !product.salesUnit ? (isBn ? 'বিক্রির একক নির্ধারিত নয়' : 'Sales unit not set') : '',
    ].filter(Boolean);
    return { product, category, vendor, issues };
  });
  const flaggedCount = catalogHealth.filter(({ issues }) => issues.length > 0).length;
  const openProducts = (filters: { category?: string; status?: string } = {}) => {
    setSearchQuery('');
    setSelectedVendorFilter('all');
    setSelectedCategoryFilter(filters.category ?? 'all');
    setSelectedStatusFilter(filters.status ?? 'all');
    setStockAlertFilter(false);
    setActiveTab('products');
  };

  /** Bulk upload: sends every picked file in ONE request, optionally bound to a variant. */
  const uploadImages = async (files: File[], variantId: string | null) => {
    if (!editingProduct?.productId || files.length === 0) return;
    setEditorError(null);
    const entries = files.map((file) => ({
      id: ++uploadSeq.current,
      name: file.name,
      variantId,
      status: 'uploading' as const,
    }));
    setUploadQueue((queue) => [...queue, ...entries]);
    const controller = new AbortController();
    uploadController.current = controller;
    try {
      const body = new FormData();
      body.set('productId', editingProduct.productId);
      if (variantId) body.set('variantId', variantId);
      for (const file of files) body.append('file', file);
      const response = await fetch('/api/media', { method: 'POST', body, signal: controller.signal });
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.results)) {
        throw new Error(
          data.code === 'STORAGE_NOT_CONFIGURED'
            ? isBn
              ? 'আপলোড স্টোরেজ কনফিগার করা নেই। সরাসরি HTTPS ছবির লিংক ব্যবহার করুন।'
              : 'Upload storage is not configured. Use a direct HTTPS image URL.'
            : data.code === 'TOO_MANY_FILES'
            ? isBn
              ? `একবারে সর্বোচ্চ ${data.maxFiles ?? 12}টি ছবি আপলোড করা যাবে।`
              : `You can upload at most ${data.maxFiles ?? 12} images at once.`
            : isBn
            ? 'ছবি আপলোড হয়নি। ফাইল ও স্টোরেজ সংযোগ যাচাই করুন।'
            : 'Upload failed. Check the files and storage connection.'
        );
      }
      const staged: Array<{ assetId: string; productId: string; variantId: string | null; previewUrl: string }> = [];
      // Map each server result back to one queue entry by name, and claim it so two
      // files with the same name can never both land on the first entry.
      const claimedEntryIds = new Set<number>();
      const failedEntryIds = new Set<number>();
      for (const result of data.results as Array<{ name: string; ok: boolean; assetId?: string; status?: string; url?: string; code?: string }>) {
        const entry =
          entries.find((item) => item.name === result.name && !claimedEntryIds.has(item.id)) ??
          entries.find((item) => !claimedEntryIds.has(item.id));
        if (!entry) break;
        claimedEntryIds.add(entry.id);
        if (result.ok && result.status === 'approved' && result.url) {
          // Super admin uploads go live immediately: attach to the variant or the gallery.
          if (variantId) {
            setEditingProduct((product) =>
              product
                ? {
                    ...product,
                    images: product.images.includes(result.url!) ? product.images : [...product.images, result.url!],
                    variants: product.variants.map((item) =>
                      item.variantId === variantId ? { ...item, imageUrl: result.url! } : item
                    ),
                  }
                : product
            );
          } else {
            setEditingProduct((product) =>
              product
                ? { ...product, images: [result.url!, ...product.images.filter((image) => image !== result.url)] }
                : product
            );
            setImageUrlsDraft((current) =>
              [result.url!, ...current.split(/[,\n]/).map((v) => v.trim()).filter((v) => v && v !== result.url)].join('\n')
            );
          }
        } else if (result.ok && result.assetId) {
          // Vendor uploads wait for moderation; fetch a signed preview for the staging strip.
          try {
            const previewResponse = await fetch(`/api/media/${result.assetId}`);
            const preview = await previewResponse.json();
            if (previewResponse.ok && preview.previewUrl) {
              staged.push({ assetId: result.assetId, productId: editingProduct.productId, variantId, previewUrl: preview.previewUrl });
            }
          } catch {
            /* A missing preview never blocks the rest of the batch. */
          }
        } else {
          failedEntryIds.add(entry.id);
          setUploadQueue((queue) =>
            queue.map((item) =>
              item.id === entry.id
                ? {
                    ...item,
                    status: 'error',
                    message:
                      result.code === 'INVALID_IMAGE' || result.code === 'INVALID_IMAGE_DIMENSIONS'
                        ? isBn
                          ? 'JPEG, PNG বা WebP (৫ MB-এর মধ্যে) দিন।'
                          : 'Use JPEG, PNG or WebP within 5 MB.'
                        : isBn
                        ? 'আপলোড ব্যর্থ হয়েছে।'
                        : 'Upload failed.',
                  }
                : item
            )
          );
        }
      }
      if (staged.length > 0) {
        setStagedImages((images) => [
          ...images.filter((image) => !staged.some((item) => item.assetId === image.assetId)),
          ...staged,
        ]);
      }
      // Successful entries leave the queue; only failures stay visible.
      setUploadQueue((queue) =>
        queue.filter((item) => !entries.some((entry) => entry.id === item.id && !failedEntryIds.has(entry.id)))
      );
      if (data.results.some((result: { ok: boolean }) => result.ok)) await onRefresh();
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        const message =
          error instanceof Error ? error.message : isBn ? 'ছবি আপলোড ব্যর্থ হয়েছে।' : 'Image upload failed.';
        setUploadQueue((queue) =>
          queue.map((item) =>
            entries.some((entry) => entry.id === item.id) ? { ...item, status: 'error', message } : item
          )
        );
      } else {
        setUploadQueue((queue) => queue.filter((item) => !entries.some((entry) => entry.id === item.id)));
      }
    }
  };

  const approveImage = async (assetId: string) => {
    setIsApproving(true);
    setEditorError(null);
    try {
      const target = stagedImages.find((image) => image.assetId === assetId);
      const response = await fetch(`/api/media/${assetId}`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok || !data.success || !data.url) {
        throw new Error(isBn ? 'ছবির অনুমোদন ব্যর্থ হয়েছে।' : 'Unable to approve this image.');
      }
      if (target?.variantId) {
        // Variant-targeted upload: the approved URL becomes that variant's image.
        setEditingProduct((product) =>
          product
            ? {
                ...product,
                images: product.images.includes(data.url) ? product.images : [...product.images, data.url],
                variants: product.variants.map((item) =>
                  item.variantId === target.variantId ? { ...item, imageUrl: data.url } : item
                ),
              }
            : product
        );
      } else {
        setEditingProduct((product) =>
          product
            ? { ...product, images: [data.url, ...product.images.filter((image) => image !== data.url)] }
            : product
        );
        setImageUrlsDraft((current) =>
          [data.url, ...current.split(/[,\n]/).map((v) => v.trim()).filter((v) => v && v !== data.url)].join(
            '\n'
          )
        );
      }
      setStagedImages((images) => images.filter((image) => image.assetId !== assetId));
      await onRefresh();
    } catch (error) {
      setEditorError(
        error instanceof Error
          ? error.message
          : isBn
          ? 'অনুমোদন ব্যর্থ হয়েছে।'
          : 'Approval failed.'
      );
    } finally {
      setIsApproving(false);
    }
  };

  /** Approve every staged image of the product being edited (bulk moderation). */
  const approveAllStaged = async () => {
    const pending = stagedImages.filter((image) => image.productId === editingProduct?.productId);
    for (const image of pending) {
      await approveImage(image.assetId);
    }
  };

  const loadPendingImages = async (productId: string) => {
    try {
      const response = await fetch(`/api/media?productId=${encodeURIComponent(productId)}`);
      if (!response.ok) return;
      const data = await response.json();
      if (data.success && Array.isArray(data.assets)) {
        setStagedImages((previous) => [
          ...previous.filter((image) => image.productId !== productId),
          ...data.assets
            .filter((asset: { previewUrl?: string }) => asset.previewUrl)
            .map((asset: { assetId: string; productId: string; variantId?: string | null; previewUrl: string }) => ({
              assetId: asset.assetId,
              productId: asset.productId,
              variantId: asset.variantId ?? null,
              previewUrl: asset.previewUrl,
            })),
        ]);
      }
    } catch {
      /* Editing by URL remains available without storage. */
    }
  };

  const handleAddNewProduct = () => {
    setEditorError(null);
    setImageUrlsDraft('');
    setUploadQueue([]);
    const defaultVendor =
      vendors.find((v) => v.status === 'active')?.vendorId ?? vendors[0]?.vendorId ?? '';
    const defaultCat = categories[0]?.id ?? '';
    setEditingProduct({
      vendorId: defaultVendor,
      commissionPercent: '15',
      categoryId: defaultCat,
      nameBn: '',
      nameEn: '',
      descriptionBn: '',
      descriptionEn: '',
      isFeatured: false,
      isFreeDelivery: false,
      requiresAdvanceCourierCharge: false,
      customAdvanceDepositPoisha: 0,
      lowStockThreshold: 5,
      salesUnit: 'pcs',
      salesUnitLabel: '',
      leadTimeDays: 2,
      status: 'draft',
      images: [],
      specs: [],
      variants: [{ ...DEFAULT_VARIANT, publicSku: `BG-${Date.now().toString().slice(-4)}` }],
    });
    setIsEditorOpen(true);
  };

  const handleEditProduct = (prod: InternalProductRecord) => {
    setEditorError(null);
    setUploadQueue([]);
    void loadPendingImages(prod.productId);
    setImageUrlsDraft((prod.images ?? []).join('\n'));
    setEditingProduct({
      productId: prod.productId,
      vendorId: prod.vendorId,
      commissionPercent: prod.commissionOverrideBp === null || prod.commissionOverrideBp === undefined
        ? '' : String(prod.commissionOverrideBp / 100),
      categoryId: prod.categoryId,
      nameBn: prod.nameBn,
      nameEn: prod.nameEn,
      descriptionBn: prod.descriptionBn,
      descriptionEn: prod.descriptionEn,
      isFeatured: prod.isFeatured,
      isFreeDelivery: prod.isFreeDelivery,
      requiresAdvanceCourierCharge: prod.requiresAdvanceCourierCharge ?? false,
      customAdvanceDepositPoisha: prod.customAdvanceDepositPoisha ?? 0,
      lowStockThreshold: prod.lowStockThreshold,
      salesUnit: prod.salesUnit ?? '',
      salesUnitLabel: prod.salesUnitLabel ?? '',
      leadTimeDays: prod.leadTimeDays,
      status: prod.status,
      images: [...(prod.images ?? [])],
      specs: prod.specs && prod.specs.length > 0 ? prod.specs.map((s) => ({ ...s })) : [],
      variants: prod.variants.map((v) => ({
        variantId: v.variantId,
        internalVendorSku: v.internalVendorSku,
        publicSku: v.publicSku,
        titleBn: v.titleBn,
        titleEn: v.titleEn,
        weightGrams: v.weightGrams,
        stockOnHand: v.stockOnHand,
        supplierCostBdt: v.supplierCostPoisha / 100,
        supplierProfitBdt: v.supplierProfitPoisha / 100,
        platformMarginBdt: v.platformMarginPoisha / 100,
        regularPriceBdt: String(Math.max(v.compareAtPricePoisha ?? 0, v.salePricePoisha) / 100),
        offerPriceBdt: (v.compareAtPricePoisha ?? 0) > v.salePricePoisha ? String(v.salePricePoisha / 100) : '',
        imageUrl: v.imageUrl ?? prod.images[0] ?? '',
        size: v.attributes?.['সাইজ'] ?? v.attributes?.['size'] ?? '',
        color: v.attributes?.['রং'] ?? v.attributes?.['color'] ?? '',
        attributes: v.attributes ?? {},
      })),
    });
    setIsEditorOpen(true);
  };

  const handleEditProductRef = useRef(handleEditProduct);
  handleEditProductRef.current = handleEditProduct;
  const productsRef = useRef(products);
  productsRef.current = products;

  useEffect(() => {
    const token = `${deepLinkNonce}:${initialTab}:${initialStockAlertFilter}:${initialStockMode ?? ''}:${initialStatusFilter ?? ''}:${focusedProductId ?? ''}:${focusedVariantId ?? ''}`;
    if (deepLinkNonce === 0 && !focusedProductId) return;
    if (handledDeepLinkRef.current === token) return;

    if (initialTab) setActiveTab(initialTab);
    setStockAlertFilter(initialStockAlertFilter);
    setStockModeFilter(initialStockMode ?? 'all');
    setSelectedStatusFilter(initialStatusFilter ?? 'all');

    if (focusedProductId) {
      const target = productsRef.current.find((item) => item.productId === focusedProductId);
      if (target) {
        handledDeepLinkRef.current = token;
        setActiveTab('products');
        handleEditProductRef.current(target);
        consumeDeepLinkRef.current?.();
      }
    } else {
      handledDeepLinkRef.current = token;
    }
  }, [
    deepLinkNonce,
    initialTab,
    initialStockAlertFilter,
    initialStockMode,
    initialStatusFilter,
    focusedProductId,
    focusedVariantId,
    products.length,
  ]);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct || isSaving) return;
    setIsSaving(true);
    setEditorError(null);
    setFeedbackMsg(null);

    try {
      const originalProduct = products.find((product) => product.productId === editingProduct.productId);
      let commissionBp: number | null;
      try {
        commissionBp = productCommissionBp(editingProduct.commissionPercent);
        if (commissionBp === null && !editingProduct.productId) throw new RangeError('Rate required');
      } catch {
        throw new Error(isBn ? 'পণ্যের কমিশন ০–১০০% (সর্বোচ্চ দুই দশমিক) হতে হবে।' : 'Product commission must be 0–100% (at most two decimal places).');
      }
      const payloadVariants = editingProduct.variants.map((v) => {
        const costPoisha = parseTakaStringToPoisha(String(v.supplierCostBdt));
        const profitPoisha = parseTakaStringToPoisha(String(v.supplierProfitBdt));
        const payablePoisha = costPoisha + profitPoisha;
        const originalVariant = originalProduct?.variants.find((variant) => variant.variantId === v.variantId);
        // Saving descriptive details must not silently reprice existing stock.
        // A changed rate or changed supplier payable deliberately recalculates it.
        const unchangedPricing = originalVariant &&
          originalProduct?.commissionOverrideBp === commissionBp &&
          originalVariant.supplierCostPoisha === costPoisha &&
          originalVariant.supplierProfitPoisha === profitPoisha;
        const marginPoisha = unchangedPricing
          ? originalVariant.platformMarginPoisha
          : commissionBp === null && editingProduct.productId
            ? parseTakaStringToPoisha(String(v.platformMarginBdt))
            : productMarginPoisha(v.supplierCostBdt, v.supplierProfitBdt, commissionBp ?? 0);
        const regularPoisha = v.regularPriceBdt ? parseTakaStringToPoisha(v.regularPriceBdt) : payablePoisha + marginPoisha;
        const salePricePoisha = v.offerPriceBdt ? parseTakaStringToPoisha(v.offerPriceBdt) : regularPoisha;
        if (v.offerPriceBdt && (salePricePoisha <= 0 || salePricePoisha >= regularPoisha)) {
          throw new Error(isBn ? 'অফার মূল্য নিয়মিত মূল্যের চেয়ে কম ও শূন্যের বেশি হতে হবে।' : 'Offer price must be positive and below the regular price.');
        }
        if (salePricePoisha <= 0 || salePricePoisha < payablePoisha) {
          throw new Error(isBn ? 'বিক্রয় মূল্য শূন্যের বেশি হতে হবে এবং সাপ্লায়ারের প্রদেয়ের কম হতে পারবে না।' : 'Selling price must be positive and cover the supplier payable.');
        }

        const trimmedVariantImg = v.imageUrl.trim();
        const attributes = { ...v.attributes };
        for (const [localKey, legacyKey, value] of [['সাইজ', 'size', v.size], ['রং', 'color', v.color]]) {
          const key = legacyKey in attributes && !(localKey in attributes) ? legacyKey : localKey;
          delete attributes[localKey];
          delete attributes[legacyKey];
          if (value.trim()) attributes[key] = value.trim();
        }
        return {
          variantId: v.variantId,
          internalVendorSku: v.internalVendorSku || `VND-${v.publicSku}`,
          publicSku: v.publicSku,
          titleBn: v.titleBn,
          titleEn: v.titleEn || v.titleBn,
          attributes,
          imageUrl: trimmedVariantImg || null,
          supplierCostPoisha: costPoisha,
          supplierProfitPoisha: profitPoisha,
          supplierPayablePoisha: payablePoisha,
          platformMarginPoisha: salePricePoisha - payablePoisha,
          salePricePoisha,
          mrpPricePoisha: v.offerPriceBdt ? regularPoisha : 0,
          stockOnHand: Number(v.stockOnHand) || 0,
          weightGrams: v.weightGrams,
          isActive: true,
        };
      });

      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_product',
          product: {
            productId: editingProduct.productId,
            vendorId: editingProduct.vendorId,
            commissionOverrideBp: commissionBp,
            categoryId: editingProduct.categoryId,
            nameBn: editingProduct.nameBn,
            nameEn: editingProduct.nameEn,
            descriptionBn: editingProduct.descriptionBn,
            descriptionEn: editingProduct.descriptionEn || editingProduct.descriptionBn,
            isFeatured: editingProduct.isFeatured,
            isFreeDelivery: editingProduct.isFreeDelivery,
            requiresAdvanceCourierCharge: Boolean(editingProduct.requiresAdvanceCourierCharge),
            customAdvanceDepositPoisha: Number(editingProduct.customAdvanceDepositPoisha) || 0,
            lowStockThreshold: editingProduct.lowStockThreshold,
            leadTimeDays: editingProduct.leadTimeDays,
            salesUnit: editingProduct.salesUnit || undefined,
            salesUnitLabel: editingProduct.salesUnit ? editingProduct.salesUnitLabel : undefined,
            status: editingProduct.status,
            images: Array.from(new Set(editingProduct.images.map((s) => s.trim()).filter(Boolean))),
            specs: editingProduct.specs.filter((s) => s.labelBn.trim() && s.valueBn.trim()),
            variants: payloadVariants,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          isBn
            ? data.errorBn || 'পণ্য সংরক্ষণ করা সম্ভব হয়নি।'
            : data.errorEn || data.errorBn || 'Failed to save product.'
        );
      }

      const feedback = buildSaveFeedback(editingProduct.status, locale);
      const savedProductId =
        (data.product as { productId?: string } | undefined)?.productId ?? editingProduct.productId;
      setFeedbackMsg({
        type: 'success',
        tone: feedback.isWarning ? 'warning' : undefined,
        text: feedback.text,
        publishProductId: feedback.kind === 'draft' ? savedProductId : undefined,
      });
      setIsEditorOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      setEditorError(
        err instanceof Error
          ? err.message
          : isBn
          ? 'পণ্য সংরক্ষণে ত্রুটি ঘটেছে।'
          : 'An error occurred while saving the product.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handlePublishProduct = async (productId: string, productTitle: string) => {
    if (publishingProductId) return;
    setPublishingProductId(productId);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'set_product_status', productId, status: 'active' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedbackMsg({
          type: 'error',
          text: isBn
            ? data.errorBn || 'পণ্যটি ওয়েবসাইটে প্রকাশ করা সম্ভব হয়নি।'
            : data.errorEn || data.errorBn || 'Could not publish this product.',
        });
        return;
      }
      setFeedbackMsg({
        type: 'success',
        text: isBn
          ? `${productTitle} এখন ওয়েবসাইটে দৃশ্যমান (সক্রিয়)।`
          : `${productTitle} is now live on the website (active).`,
      });
      await onRefresh();
    } catch {
      setFeedbackMsg({
        type: 'error',
        text: isBn ? 'সার্ভারে ত্রুটি হয়েছে।' : 'Server error while publishing product.',
      });
    } finally {
      setPublishingProductId(null);
    }
  };

  const handleConfirmArchiveProduct = async () => {
    if (!archiveTarget || isArchiving) return;
    setIsArchiving(true);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'delete_product',
          productId: archiveTarget.productId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedbackMsg({
          type: 'error',
          text: isBn
            ? data.errorBn || 'পণ্য আর্কাইভ করা সম্ভব হয়নি।'
            : data.errorEn || data.errorBn || 'Failed to archive product.',
        });
      } else {
        setFeedbackMsg({
          type: 'success',
          text: isBn
            ? 'পণ্য আর্কাইভ করা হয়েছে। পূর্বের অর্ডার ও স্টক ইতিহাস সংরক্ষিত আছে।'
            : 'Product archived. Past order and stock history has been preserved.',
        });
        setArchiveTarget(null);
        await onRefresh();
      }
    } catch {
      setFeedbackMsg({
        type: 'error',
        text: isBn ? 'সার্ভারে ত্রুটি হয়েছে।' : 'Server error while archiving product.',
      });
    } finally {
      setIsArchiving(false);
    }
  };

  const openCategoryModal = (cat?: CategoryRecord) => {
    setCategoryError(null);
    setCategoryUploadNotice('');
    if (cat) {
      setCategoryFormData({
        id: cat.id,
        nameBn: cat.nameBn,
        nameEn: cat.nameEn,
        descriptionBn: cat.descriptionBn,
        descriptionEn: cat.descriptionEn,
        iconName: cat.iconName,
        imageUrl: cat.imageUrl || '',
        sortOrder: cat.sortOrder,
        isActive: cat.isActive,
      });
    } else {
      setCategoryFormData({
        id: '',
        nameBn: '',
        nameEn: '',
        descriptionBn: '',
        descriptionEn: '',
        iconName: 'Package',
        imageUrl: '',
        sortOrder: categories.length + 1,
        isActive: true,
      });
    }
    setIsCategoryModalOpen(true);
  };

  const uploadCategoryImage = async (file: File) => {
    setCategoryError(null);
    setCategoryUploadNotice('');
    setIsUploadingCategory(true);
    try {
      const form = new FormData();
      form.set('purpose', 'category');
      form.set('file', file);
      const response = await fetch('/api/admin/brand-media', { method: 'POST', body: form });
      const result = await response.json();
      if (!response.ok || !result.success || typeof result.url !== 'string') {
        throw new Error((isBn ? result.errorBn : result.errorEn) || (isBn ? 'ছবি আপলোড করা যায়নি।' : 'Image upload failed.'));
      }
      setCategoryFormData(current => ({ ...current, imageUrl: result.url }));
      setCategoryUploadNotice(isBn ? 'ছবি আপলোড হয়েছে। প্রকাশ করতে ক্যাটাগরি সেভ করুন।' : 'Image uploaded. Save the category to publish it.');
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : (isBn ? 'ছবি আপলোড করা যায়নি।' : 'Image upload failed.'));
    } finally { setIsUploadingCategory(false); }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingCategory || isUploadingCategory) return;
    setIsSavingCategory(true);
    setCategoryError(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_category',
          category: {
            id: categoryFormData.id || undefined,
            nameBn: categoryFormData.nameBn,
            nameEn: categoryFormData.nameEn,
            descriptionBn: categoryFormData.descriptionBn,
            descriptionEn: categoryFormData.descriptionEn || categoryFormData.descriptionBn,
            iconName: categoryFormData.iconName,
            imageUrl: categoryFormData.imageUrl.trim(),
            sortOrder: Number(categoryFormData.sortOrder),
            isActive: categoryFormData.isActive,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setCategoryError(
          isBn
            ? data.errorBn || 'ক্যাটাগরি সংরক্ষণ ব্যর্থ হয়েছে।'
            : data.errorEn || data.errorBn || 'Failed to save category.'
        );
      } else {
        setIsCategoryModalOpen(false);
        setFeedbackMsg({
          type: 'success',
          text: isBn ? 'ক্যাটাগরি সফলভাবে সংরক্ষিত হয়েছে।' : 'Category saved.',
        });
        await onRefresh();
      }
    } catch {
      setCategoryError(isBn ? 'সার্ভারে ত্রুটি হয়েছে।' : 'Server error while saving category.');
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleModerateReview = async (reviewId: string, decision: 'approved' | 'rejected') => {
    if (moderatingReviewId) return;
    setModeratingReviewId(reviewId);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'moderate_product_review',
          reviewId,
          decision,
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; errorEn?: string };
      if (!res.ok || !data.success) {
        setFeedbackMsg({
          type: 'error',
          text: isBn
            ? data.errorBn || 'রিভিউ আপডেট ব্যর্থ।'
            : data.errorEn || data.errorBn || 'Failed to update review.',
        });
      } else {
        setFeedbackMsg({
          type: 'success',
          text:
            decision === 'approved'
              ? isBn
                ? 'রিভিউ অনুমোদিত হয়েছে।'
                : 'Review approved.'
              : isBn
              ? 'রিভিউ প্রত্যাখ্যাত হয়েছে।'
              : 'Review rejected.',
        });
        await onRefresh();
      }
    } catch {
      setFeedbackMsg({
        type: 'error',
        text: isBn ? 'সার্ভারে ত্রুটি হয়েছে।' : 'Server error while updating review.',
      });
    } finally {
      setModeratingReviewId(null);
    }
  };

  const inspectVendor = inspectProduct
    ? vendors.find((v) => v.vendorId === inspectProduct.vendorId)
    : undefined;
  const inspectCategory = inspectProduct
    ? categories.find((c) => c.id === inspectProduct.categoryId)
    : undefined;

  return (
    <div className="space-y-6">

      {/* Top Banner & Primary Actions */}
      <div className="flex flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-surface p-4 shadow-[var(--shadow-xs)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-center gap-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-ink text-bg"
            aria-hidden="true"
          >
            <Package className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-ink flex items-center gap-2">
              <span>{isBn ? 'প্রোডাক্ট ও ক্যাটাগরি স্টুডিও' : 'Product & Category Studio'}</span>
              <FunctionInfoBadge
                locale={locale}
                titleBn="প্রোডাক্ট, ক্যাটাগরি ও ৩-স্তরীয় প্রাইসিং স্টুডিও"
                titleEn="Product, Category & 3-Tier Pricing Studio"
                descriptionBn="এখান থেকে নতুন পণ্য যোগ, মাল্টি-ভ্যারিয়েন্ট SKU তৈরি, ৩-স্তরের পয়সা প্রাইসিং (সাপ্লায়ার খরচ + লাভ + প্ল্যাটফর্ম মার্জিন), ক্যাটাগরি ও কাস্টমার রিভিউ মডারেশন পরিচালনা করা হয়।"
                descriptionEn="Manages product catalog, multi-variant SKUs, 3-tier Poisha pricing (Supplier Cost + Profit + Platform Margin), categories, and customer review moderation."
                whereItWorksBn="ওভারভিউতে ক্যাটালগের সারাংশ, সকল পণ্যে তালিকা ও প্রকাশনা, ক্যাটাগরি ম্যানেজমেন্টে বিভাগ সাজানো, পণ্যের রিভিউতে ক্রয় যাচাই ও অনুমোদন, আর ক্যাটালগ স্বাস্থ্যে অসম্পূর্ণ তথ্য দেখা যাবে।"
                whereItWorksEn="Product Overview summarizes the catalog. All Products manages items and visibility. Category Management controls navigation. Product Reviews combines product evidence and moderation. Catalog Health flags missing catalog details."
                onOffBehaviorBn="• পণ্যের স্ট্যাটাস 'সক্রিয় (Active)' করলে সাথে সাথে ওয়েবসাইটে দেখা যাবে। • 'ড্রাফট (Draft)' বা 'আর্কাইভড (Archived)' রাখলে ওয়েবসাইট থেকে লুকানো থাকবে। • ড্রাফট পণ্যের পাশে 'এখনই লাইভ করুন' বাটনে চাপলে এক ক্লিকে ওয়েবসাইটে প্রকাশিত হবে।"
                onOffBehaviorEn="• Setting status to 'Active' immediately publishes the product on the storefront. • 'Draft' or 'Archived' hides it from customers. • Clicking 'Publish now' on a draft makes it live in one click."
                formulaBn="চূড়ান্ত বিক্রয় মূল্য = (সাপ্লায়ার খরচ + সাপ্লায়ার লাভ) + প্ল্যাটফর্ম মার্জিন"
                formulaEn="Final Sale Price = (Supplier Cost + Supplier Profit) + Platform Margin"
                impactBn="স্টোরফ্রন্ট ক্যাটালগ, স্মার্ট অর্ডার এন্ট্রি, ভেন্ডর এসক্রো পাওনা এবং ওয়্যারহাউস স্টক অ্যালার্টে সরাসরি প্রভাব ফেলে।"
                impactEn="Directly affects storefront catalog, Smart Order Entry, vendor escrow payables, and warehouse low-stock alerts."
              />
            </h1>
            <p className="text-xs text-muted">
              {isBn
                ? 'মাল্টি-ভ্যারিয়েন্ট SKU, ৩-স্তরীয় পয়সা প্রাইসিং ও ওয়্যারহাউস স্টক'
                : 'Multi-variant SKU, 3-tier Poisha pricing and warehouse inventory'}
            </p>
          </div>
        </div>

        {isSuperAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddNewProduct}
              className="flex min-h-11 items-center gap-1.5 rounded-[var(--radius-md)] border border-ink bg-ink px-4 py-2 text-xs font-semibold text-bg shadow-[var(--shadow-xs)] transition-opacity hover:opacity-90"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {isBn ? 'নতুন পণ্য যোগ করুন' : 'Add New Product'}
            </button>
            <button
              type="button"
              onClick={() => openCategoryModal()}
              className="flex min-h-11 items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-xs font-semibold text-ink transition-colors hover:border-ink/30"
            >
              <Layers className="w-4 h-4 text-muted" aria-hidden="true" />
              {isBn ? 'ক্যাটাগরি যোগ করুন' : 'Add Category'}
            </button>
          </div>
        )}
      </div>

      {feedbackMsg && (
        <div
          role={feedbackMsg.type === 'error' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-3 p-3 text-xs font-medium border text-ink ${
            feedbackMsg.type === 'error'
              ? 'bg-danger/10 border-danger/40'
              : feedbackMsg.tone === 'warning'
              ? 'bg-warning/10 border-warning/40'
              : 'bg-success/10 border-success/40'
          }`}
        >
          <span className="flex-1 min-w-[200px]">{feedbackMsg.text}</span>
          {feedbackMsg.publishProductId && (
            <button
              type="button"
              disabled={publishingProductId !== null}
              onClick={() =>
                void handlePublishProduct(feedbackMsg.publishProductId as string, isBn ? 'পণ্যটি' : 'The product')
              }
              className="min-h-11 inline-flex items-center gap-1.5 px-3 border border-ink bg-ink text-bg font-semibold disabled:opacity-50"
            >
              <Globe className="w-4 h-4" aria-hidden="true" />
              {isBn ? 'এখনই লাইভ করুন' : 'Publish now'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            aria-label={isBn ? 'বার্তা বন্ধ করুন' : 'Dismiss message'}
            className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 flex items-center justify-center shrink-0 hover:opacity-80"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div role="tablist" aria-label={isBn ? 'প্রোডাক্ট স্টুডিও বিভাগসমূহ' : 'Product Studio sections'} className="flex flex-wrap gap-1 rounded-lg border border-border bg-surface p-1.5 text-xs">
        {STUDIO_TABS.map(([key, bn, en], index) => (
          <button key={key} id={`${idPrefix}-tab-${key}`} role="tab" type="button"
            aria-selected={activeTab === key} aria-controls={activeTab === key ? `${idPrefix}-panel-${key}` : undefined}
            tabIndex={activeTab === key ? 0 : -1} onClick={() => setActiveTab(key)}
            onKeyDown={(event) => {
              const last = STUDIO_TABS.length - 1;
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : event.key === 'ArrowRight' ? (index + 1) % STUDIO_TABS.length : event.key === 'ArrowLeft' ? (index + last) % STUDIO_TABS.length : -1;
              if (next < 0) return;
              event.preventDefault();
              const nextKey = STUDIO_TABS[next][0];
              setActiveTab(nextKey);
              document.getElementById(`${idPrefix}-tab-${nextKey}`)?.focus();
            }}
            className={`min-h-11 rounded-md px-3 font-semibold ${activeTab === key ? 'bg-ink text-bg' : 'text-muted hover:bg-bg hover:text-ink'}`}>
            {isBn ? bn : en}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <section id={`${idPrefix}-panel-overview`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-overview`} className="space-y-4">
          <div className="grid gap-4 rounded-lg border-l-4 border-ink bg-surface p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
            <div>
              <p className="text-xs font-semibold text-muted">{isBn ? 'ক্যাটালগ ড্যাশবোর্ড' : 'Catalog dashboard'}</p>
              <h2 className="font-display text-2xl font-bold text-ink">{isBn ? 'প্রোডাক্ট ওভারভিউ' : 'Product Overview'}</h2>
              <p className="mt-1 text-sm text-muted">{isBn ? 'প্রকাশনা, স্টক ও রিভিউয়ের বর্তমান অবস্থা এক নজরে।' : 'Track publication, inventory and review workload in one place.'}</p>
            </div>
            <button type="button" className="min-h-11 rounded-md border border-border px-4 text-sm font-semibold text-ink hover:border-ink" onClick={() => openProducts()}>{isBn ? 'সকল পণ্য দেখুন' : 'Browse all products'}</button>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {([
              [isBn ? 'মোট পণ্য' : 'Total products', products.length, () => openProducts()],
              [isBn ? 'ওয়েবসাইটে লাইভ' : 'Live on storefront', storefrontVisibilitySummary.live, () => openProducts({ status: 'active' })],
              [isBn ? 'অপেক্ষমাণ রিভিউ' : 'Pending reviews', reviewPending, () => { setReviewProductId('all'); setActiveTab('reviews'); }],
              [isBn ? 'পর্যালোচনা দরকার' : 'Catalog issues', flaggedCount, () => { setHealthFilter('issues'); setActiveTab('connectivity'); }],
            ] as const).map(([label, count, action]) => (
              <button key={label} type="button" onClick={action} className="min-w-0 rounded-lg border border-border bg-surface p-3 text-left text-ink hover:border-ink">
                <span className="block text-xs font-semibold text-muted">{label}</span>
                <strong className="text-2xl tabular-nums">{formatLocaleNumber(count, locale)}</strong>
              </button>
            ))}
          </div>
          {/* Catalog intake: new products per day / per month, with add-dates */}
          <CatalogIntakePanel products={products} isBn={isBn} variant="full" />

          {/* Storefront visibility summary — the answer to "নতুন পণ্য দেখা যাচ্ছে না" */}
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-border bg-surface p-3 text-xs shadow-[var(--shadow-xs)]"
          >
            <p className="text-ink font-medium">
              {isBn
                ? `${formatLocaleNumber(storefrontVisibilitySummary.live, locale)} টি পণ্য ওয়েবসাইটে দৃশ্যমান`
                : `${formatLocaleNumber(storefrontVisibilitySummary.live, locale)} of ${formatLocaleNumber(
                    storefrontVisibilitySummary.total,
                    locale
                  )} products are live on the website`}
              {storefrontVisibilitySummary.drafts > 0 && (
                <span className="text-muted font-normal">
                  {' · '}
                  {isBn
                    ? `${formatLocaleNumber(storefrontVisibilitySummary.drafts, locale)} টি ড্রাফট — ওয়েবসাইটে দেখা যাচ্ছে না`
                    : `${formatLocaleNumber(
                        storefrontVisibilitySummary.drafts,
                        locale
                      )} draft${storefrontVisibilitySummary.drafts === 1 ? '' : 's'} — not on the website`}
                </span>
              )}
            </p>
            {storefrontVisibilitySummary.drafts > 0 && (
              <button
                type="button"
                onClick={() => openProducts({ status: 'draft' })}
                className="min-h-11 inline-flex items-center px-3 border border-border bg-bg text-ink font-semibold hover:border-ink"
              >
                {isBn ? 'ড্রাফট পণ্য দেখুন' : 'Show draft products'}
              </button>
            )}
          </div>

          {/* Stock health strip — answers "স্টক আউট কিনা" before scrolling the table.
              Archived products are off the storefront, so their units are not sellable
              and must never inflate these tiles. */}
          <div className="space-y-1">
            <p className="text-[11px] text-muted">
              {isBn
                ? 'স্টক স্বাস্থ্য — সক্রিয় ও ড্রাফট পণ্য (আর্কাইভড বাদে)'
                : 'Stock health — active and draft products (archived excluded)'}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(() => {
                const health = products
                  .filter((product) => product.status !== 'archived')
                  .reduce((acc, product) => {
                    for (const variant of product.variants ?? []) {
                      const one = summarizeVariantStock(variant, product.lowStockThreshold);
                      acc.onHand += one.onHand;
                      acc.reserved += one.reserved;
                      acc.available += one.available;
                      if (one.state === 'out') acc.out += 1;
                      else if (one.state === 'low') acc.low += 1;
                      else acc.ok += 1;
                    }
                    return acc;
                  },
                  { onHand: 0, reserved: 0, available: 0, out: 0, low: 0, ok: 0 }
                );
                const tiles = [
                  {
                    key: 'available',
                    label: isBn ? 'বিক্রয়যোগ্য পিস' : 'Sellable units',
                    value: health.available,
                    tone: 'text-ink',
                    icon: <PackageCheck className="h-4 w-4" aria-hidden="true" />,
                  },
                  {
                    key: 'reserved',
                    label: isBn ? 'রিজার্ভড পিস' : 'Reserved units',
                    value: health.reserved,
                    tone: 'text-ink',
                    icon: <Boxes className="h-4 w-4" aria-hidden="true" />,
                  },
                  {
                    key: 'low',
                    label: isBn ? 'কম স্টক ভ্যারিয়েন্ট' : 'Low-stock variants',
                    value: health.low,
                    tone: 'text-warning',
                    icon: <AlertTriangle className="h-4 w-4" aria-hidden="true" />,
                  },
                  {
                    key: 'out',
                    label: isBn ? 'স্টক আউট ভ্যারিয়েন্ট' : 'Out-of-stock variants',
                    value: health.out,
                    tone: 'text-danger',
                    icon: <PackageX className="h-4 w-4" aria-hidden="true" />,
                  },
                ];
                return tiles.map((tile) => (
                  <div
                    key={tile.key}
                    data-testid={`stock-health-${tile.key}`}
                    className="rounded-[var(--radius-lg)] border border-border bg-surface p-3 shadow-[var(--shadow-xs)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-muted">{tile.label}</span>
                      <span className={tile.tone}>{tile.icon}</span>
                    </div>
                    <p className={`mt-1 text-2xl font-bold tabular-nums ${tile.tone}`}>
                      {formatLocaleNumber(tile.value, locale)}
                    </p>
                  </div>
                ));
              })()}
            </div>
          </div>

        </section>
      )}

      {activeTab === 'products' && (
        <section id={`${idPrefix}-panel-products`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-products`} className="space-y-4">
          {isSuperAdmin && <CatalogImportPanel locale={locale} onComplete={onRefresh} />}
          {/* Filter Bar */}
          <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-lg)] border border-border bg-surface p-3 shadow-[var(--shadow-xs)] sm:grid-cols-2 xl:grid-cols-5">
            <div className="relative">
              <label htmlFor={`${idPrefix}-filter-search`} className="sr-only">
                {isBn ? 'নাম বা SKU দিয়ে সার্চ করুন' : 'Search by name or SKU'}
              </label>
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" aria-hidden="true" />
              <input
                id={`${idPrefix}-filter-search`}
                type="text"
                placeholder={isBn ? 'নাম বা SKU দিয়ে সার্চ করুন...' : 'Search by name or SKU...'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full min-h-11 rounded-[var(--radius-md)] border border-border bg-bg py-2 pl-9 pr-3 text-base text-ink focus:border-ink focus:outline-none lg:text-xs"
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-filter-category`} className="sr-only">
                {isBn ? 'ক্যাটাগরি ফিল্টার' : 'Filter by category'}
              </label>
              <select
                id={`${idPrefix}-filter-category`}
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="w-full min-h-11 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base text-ink focus:border-ink focus:outline-none lg:text-xs"
              >
                <option value="all">{isBn ? 'সকল ক্যাটাগরি' : 'All Categories'}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {isBn ? c.nameBn : c.nameEn} ({isBn ? c.nameEn : c.nameBn})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-filter-vendor`} className="sr-only">
                {isBn ? 'ভেন্ডর ফিল্টার' : 'Filter by vendor'}
              </label>
              <select
                id={`${idPrefix}-filter-vendor`}
                value={selectedVendorFilter}
                onChange={(e) => setSelectedVendorFilter(e.target.value)}
                className="w-full min-h-11 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base text-ink focus:border-ink focus:outline-none lg:text-xs"
              >
                <option value="all">{isBn ? 'সকল ভেন্ডর' : 'All Vendors'}</option>
                {vendors.map((v) => (
                  <option key={v.vendorId} value={v.vendorId}>
                    {isBn ? v.businessNameBn : v.businessNameEn} ({isBn ? v.businessNameEn : v.businessNameBn})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-filter-status`} className="sr-only">
                {isBn ? 'স্ট্যাটাস ফিল্টার' : 'Filter by status'}
              </label>
              <select
                id={`${idPrefix}-filter-status`}
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                className="w-full min-h-11 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base text-ink focus:border-ink focus:outline-none lg:text-xs"
              >
                <option value="all">{isBn ? 'সকল স্ট্যাটাস' : 'All Statuses'}</option>
                <option value="active">{isBn ? 'সক্রিয় (Active)' : 'Active'}</option>
                <option value="draft">{isBn ? 'ড্রাফট (Draft)' : 'Draft'}</option>
                <option value="archived">{isBn ? 'আর্কাইভড (Archived)' : 'Archived'}</option>
              </select>
            </div>
            <label className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-bg px-3 text-sm font-medium text-ink">
              <input type="checkbox" checked={stockAlertFilter} onChange={(event) => setStockAlertFilter(event.target.checked)} />
              {isBn ? 'কম স্টক বা স্টক নেই' : 'Low or out of stock'}
            </label>
          </div>

          {/* Product Table — one row per product, one sub-row per variant so
              "কোন ভ্যারিয়েন্টের কত পিস আছে" is answered on sight instead of
              behind an aggregate number. */}
          <div
            data-focus-target={focusTargetAttr('section', 'catalog-products')}
            tabIndex={0}
            role="region"
            className="overflow-x-auto rounded-[var(--radius-lg)] border border-border bg-surface shadow-[var(--shadow-sm)]"
          >
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="p-3">{isBn ? 'পণ্য' : 'Product'}</th>
                  <th className="p-3">{isBn ? 'ভ্যারিয়েন্ট ও স্টক' : 'Variants & Stock'}</th>
                  <th className="p-3 text-right">{isBn ? 'মূল্য (বিক্রয়)' : 'Price (Retail)'}</th>
                  <th className="p-3 text-right">{isBn ? 'স্টক সারাংশ' : 'Stock Summary'}</th>
                  <th className="p-3 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted space-y-3">
                      <p>
                        {hasActiveFilters
                          ? isBn
                            ? 'বর্তমান ফিল্টারে কোনো পণ্য পাওয়া যায়নি।'
                            : 'No products match the current filters.'
                          : isBn
                          ? 'কোনো পণ্য পাওয়া যায়নি। নতুন পণ্য যোগ করুন।'
                          : 'No products found in the catalog yet.'}
                      </p>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="inline-flex min-h-11 items-center px-4 py-2 bg-bg border border-border text-ink font-semibold text-xs hover:border-ink rounded-[var(--radius-md)]"
                        >
                          {isBn ? 'ফিল্টার রিসেট করুন' : 'Clear filters'}
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => {
                    const category = categories.find((c) => c.id === p.categoryId);
                    const vendor = vendors.find((v) => v.vendorId === p.vendorId);
                    const rollup = summarizeProductStock(p.variants ?? [], p.lowStockThreshold);
                    const visibility = describeStorefrontVisibility(p.status);
                    const displayTitle = isBn ? p.nameBn : p.nameEn || p.nameBn;
                    const unitLabel = salesUnitDisplay(p, locale);
                    const variantCountLabel = isBn
                      ? `${formatLocaleNumber(p.variants.length, locale)} টি ভ্যারিয়েন্ট`
                      : `${formatLocaleNumber(p.variants.length, locale)} ${
                          p.variants.length === 1 ? 'variant' : 'variants'
                        }`;
                    const stateTone =
                      rollup.state === 'out'
                        ? 'bg-danger/10 text-danger border-danger/35'
                        : rollup.state === 'low'
                        ? 'bg-warning/10 text-warning-ink border-warning/35'
                        : 'bg-success/10 text-success-ink border-success/35';

                    return (
                      <tr
                        key={p.productId}
                        data-focus-target={p.productId ? focusTargetAttr('product', p.productId) : undefined}
                        className="align-top transition-colors"
                      >
                        {/* Product identity */}
                        <td className="p-3 min-w-[230px]">
                          <div className="flex items-start gap-3">
                            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[var(--radius-md)] border border-border bg-bg">
                              {p.images && p.images[0] ? (
                                <img
                                  src={productImageUrl(p.images[0])}
                                  onError={productImageFallback}
                                  alt={displayTitle}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-muted">
                                  <Package className="h-5 w-5" aria-hidden="true" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 space-y-1">
                              <p className="font-bold leading-snug text-ink">{displayTitle}</p>
                              <p className="font-mono text-[11px] text-muted">
                                {isBn ? p.nameEn : p.nameBn}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <span
                                  data-testid={`product-status-${visibility.key}`}
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                    visibility.key === 'visible'
                                      ? 'border-success/35 bg-success/10 text-success-ink'
                                      : visibility.key === 'draft'
                                      ? 'border-warning/35 bg-warning/10 text-warning-ink'
                                      : 'border-border bg-bg text-muted'
                                  }`}
                                >
                                  {isBn ? visibility.labelBn : visibility.labelEn}
                                </span>
                                {p.isFeatured && (
                                  <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] font-semibold text-ink">
                                    {isBn ? 'নির্বাচিত' : 'Featured'}
                                  </span>
                                )}
                                {p.isFreeDelivery && (
                                  <span className="rounded-full border border-info/35 bg-info/10 px-2 py-0.5 text-[10px] font-semibold text-info">
                                    {isBn ? 'ফ্রি ডেলিভারি' : 'Free delivery'}
                                  </span>
                                )}
                              </div>
                              <p className="pt-0.5 text-[11px] text-muted">
                                <span className="font-semibold text-ink">
                                  {category ? (isBn ? category.nameBn : category.nameEn) : p.categoryId}
                                </span>
                                {' · '}
                                {vendor ? (isBn ? vendor.businessNameBn : vendor.businessNameEn) : p.vendorBusinessName}
                                <span className="font-mono"> · {p.vendorCode}</span>
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Per-variant stock: the core of the reported problem */}
                        <td className="p-3 min-w-[320px]">
                          <div className="mb-1.5 flex items-center gap-2">
                            <span className="text-[11px] font-semibold text-ink">{variantCountLabel}</span>
                            <span className="text-[10px] text-muted">
                              {isBn ? `লো-স্টক সীমা ${formatLocaleNumber(p.lowStockThreshold, locale)}` : `low-stock limit ${formatLocaleNumber(p.lowStockThreshold, locale)}`}
                            </span>
                          </div>
                          <ul className="space-y-1.5">
                            {(p.variants ?? []).map((v) => {
                              const stock = summarizeVariantStock(v, p.lowStockThreshold);
                              const tone =
                                stock.state === 'out'
                                  ? 'border-danger/30 bg-danger/[0.06]'
                                  : stock.state === 'low'
                                  ? 'border-warning/30 bg-warning/[0.06]'
                                  : 'border-border bg-bg';
                              return (
                                <li
                                  key={v.variantId}
                                  data-testid={`variant-stock-${v.variantId}`}
                                  data-stock-state={stock.state}
                                  className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[var(--radius-md)] border px-2 py-1.5 ${tone}`}
                                >
                                  <span className="font-mono text-[11px] font-semibold text-ink">
                                    {v.publicSku}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
                                    {describeVariantAxes(
                                      v.attributes,
                                      isBn ? v.titleBn : v.titleEn || v.titleBn
                                    )}
                                  </span>
                                  <span className="whitespace-nowrap text-[11px] text-muted">
                                    {isBn ? 'রিজার্ভ' : 'res.'}{' '}
                                    <span className="font-semibold text-ink">
                                      {formatLocaleNumber(stock.reserved, locale)}
                                    </span>
                                  </span>
                                  <span
                                    className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                      stock.state === 'out'
                                        ? 'border-danger/35 bg-danger/10 text-danger'
                                        : stock.state === 'low'
                                        ? 'border-warning/35 bg-warning/10 text-warning-ink'
                                        : 'border-success/35 bg-success/10 text-success-ink'
                                    }`}
                                  >
                                    {formatLocaleNumber(stock.available, locale)}{' '}
                                    {unitLabel || (isBn ? 'পিস' : 'pc')} · {variantStockLabel(stock.state, isBn)}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                          {(p.variants ?? []).some((v) => (v.stockInTransit ?? 0) > 0 || (v.stockDamaged ?? 0) > 0) && (
                            <p className="mt-1.5 text-[10px] text-muted">
                              {isBn ? 'পথে:' : 'In transit:'}{' '}
                              {formatLocaleNumber(
                                (p.variants ?? []).reduce((s, v) => s + (v.stockInTransit || 0), 0),
                                locale
                              )}
                              {' · '}
                              {isBn ? 'ড্যামেজ:' : 'Damaged:'}{' '}
                              {formatLocaleNumber(
                                (p.variants ?? []).reduce((s, v) => s + (v.stockDamaged || 0), 0),
                                locale
                              )}
                            </p>
                          )}
                        </td>

                        {/* Retail price range across variants */}
                        <td className="p-3 text-right whitespace-nowrap">
                          {(() => {
                            const variants = p.variants ?? [];
                            if (variants.length === 0) return <span className="text-muted">—</span>;
                            const prices = variants.map((v) => v.salePricePoisha);
                            // Show the payable for the same variants the price range covers —
                            // a single variants[0] figure contradicted a ৳a – ৳b range. A
                            // record without a payable falls back to 0 instead of NaN.
                            const payables = variants.map((v) =>
                              Number.isFinite(v.supplierPayablePoisha) ? v.supplierPayablePoisha : 0
                            );
                            const min = Math.min(...prices);
                            const max = Math.max(...prices);
                            const minPayable = Math.min(...payables);
                            const maxPayable = Math.max(...payables);
                            return (
                              <div className="space-y-0.5">
                                <p className="text-sm font-bold tabular-nums text-ink">
                                  {min === max
                                    ? formatPoishaToBdt(min, locale)
                                    : `${formatPoishaToBdt(min, locale)} – ${formatPoishaToBdt(max, locale)}`}
                                  {unitLabel && <span className="text-[11px] font-medium text-muted"> / {unitLabel}</span>}
                                </p>
                                {isSuperAdmin && <p className="text-[10px] text-muted">
                                  {`${isBn ? 'সাপ্লায়ার প্রদেয়' : 'supplier'} ${formatPoishaToBdt(
                                    minPayable,
                                    locale
                                  )}${
                                    minPayable === maxPayable
                                      ? ''
                                      : ` – ${formatPoishaToBdt(maxPayable, locale)}`
                                  }`}
                                </p>}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Roll-up */}
                        <td className="p-3 text-right align-middle">
                          <div className="flex flex-col items-end gap-1">
                            <span
                              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${stateTone}`}
                            >
                              {variantStockLabel(rollup.state, isBn)}
                            </span>
                            <p className="text-xs tabular-nums text-ink">
                              <span className="text-base font-bold">
                                {formatLocaleNumber(rollup.available, locale)}
                              </span>{' '}
                              {isBn ? `${unitLabel || 'পিস'} বিক্রয়যোগ্য` : `${unitLabel ? `${unitLabel} ` : ''}sellable`}
                            </p>
                            <p className="text-[10px] tabular-nums text-muted">
                              {isBn ? 'মোট' : 'on hand'} {formatLocaleNumber(rollup.onHand, locale)}
                              {' · '}
                              {isBn ? 'রিজার্ভ' : 'reserved'} {formatLocaleNumber(rollup.reserved, locale)}
                            </p>
                            {rollup.outOfStockVariants > 0 && (
                              <p className="text-[10px] font-semibold text-danger">
                                {isBn
                                  ? `${formatLocaleNumber(rollup.outOfStockVariants, locale)} টি ভ্যারিয়েন্ট শেষ`
                                  : `${formatLocaleNumber(rollup.outOfStockVariants, locale)} variant${
                                      rollup.outOfStockVariants === 1 ? '' : 's'
                                    } out`}
                              </p>
                            )}
                            <p className="text-[10px] text-muted">
                              {p.createdAt
                                ? isBn
                                  ? `যোগ ${formatIntakeDate(p.createdAt, isBn)}`
                                  : `Added ${formatIntakeDate(p.createdAt, false)}`
                                : isBn
                                ? 'তারিখ নেই'
                                : 'No date'}
                            </p>
                          </div>
                        </td>

                        <td className="p-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {reviewedProductIds.has(p.productId) && (
                              <button type="button" className="min-h-11 rounded-md border border-border px-2 text-[11px] font-semibold text-ink hover:border-ink"
                                aria-label={isBn ? `${displayTitle} এর রিভিউ` : `Reviews for ${displayTitle}`}
                                onClick={() => { setReviewProductId(p.productId); setActiveTab('reviews'); }}>
                                {isBn ? 'রিভিউ' : 'Reviews'}
                              </button>
                            )}
                            <button
                              type="button"
                              title={isBn ? 'পণ্যের সংযোগের তথ্য দেখুন' : 'View product linkage details'}
                              aria-label={
                                isBn
                                  ? `${displayTitle} এর সংযোগের তথ্য দেখুন`
                                  : `View linkage details for ${displayTitle}`
                              }
                              onClick={() => setInspectProduct(p)}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] border border-border bg-bg text-ink hover:border-ink"
                            >
                              <TrendingUp className="w-4 h-4 text-accent" aria-hidden="true" />
                            </button>
                            {isSuperAdmin && (
                              <>
                                <button
                                  type="button"
                                  title={isBn ? 'পণ্য এডিট করুন' : 'Edit product'}
                                  aria-label={isBn ? `${displayTitle} এডিট করুন` : `Edit ${displayTitle}`}
                                  onClick={() => handleEditProduct(p)}
                                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] border border-border bg-bg text-ink hover:border-ink"
                                >
                                  <Edit2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                                {visibility.canPublish && (
                                  <button
                                    type="button"
                                    disabled={publishingProductId !== null}
                                    title={isBn ? 'এখনই ওয়েবসাইটে লাইভ করুন' : 'Publish to the website now'}
                                    aria-label={
                                      isBn
                                        ? `${displayTitle} ওয়েবসাইটে লাইভ করুন`
                                        : `Publish ${displayTitle} to the website`
                                    }
                                    onClick={() => void handlePublishProduct(p.productId, displayTitle)}
                                    className="inline-flex min-h-11 items-center gap-1 rounded-[var(--radius-md)] border border-ink bg-ink px-2.5 text-[11px] font-semibold text-bg disabled:opacity-50"
                                  >
                                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                                    {isBn ? 'লাইভ করুন' : 'Publish'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={p.status === 'archived'}
                                  title={
                                    p.status === 'archived'
                                      ? isBn
                                        ? 'ইতিমধ্যে আর্কাইভড'
                                        : 'Already archived'
                                      : isBn
                                      ? 'পণ্য আর্কাইভ করুন'
                                      : 'Archive product'
                                  }
                                  aria-label={isBn ? `${displayTitle} আর্কাইভ করুন` : `Archive ${displayTitle}`}
                                  onClick={() => setArchiveTarget(p)}
                                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] border border-border bg-bg text-danger hover:border-danger disabled:opacity-40"
                                >
                                  <Archive className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: CATEGORY MANAGER */}
      {activeTab === 'categories' && (
        <div
          id={`${idPrefix}-panel-categories`}
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-categories`}
          className="space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-surface border border-border text-xs">
            <p className="text-muted">
              {isBn
                ? 'স্টোরফ্রন্ট নেভিগেশন ও হোমপেজের ফিল্টার সেকশনের জন্য ক্যাটাগরি তৈরি ও সাজানো।'
                : 'Create and organize categories for storefront navigation and catalog filters.'}
            </p>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => openCategoryModal()}
                className="flex min-h-11 shrink-0 items-center gap-1.5 px-3 py-2 bg-ink text-bg font-semibold text-xs border border-ink"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                {isBn ? 'নতুন ক্যাটাগরি' : 'New Category'}
              </button>
            )}
          </div>

          {!categories.length && <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">{isBn ? 'এখনো কোনো ক্যাটাগরি নেই।' : 'No categories yet.'}</p>}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[...categories].sort((a, b) => a.sortOrder - b.sortOrder).map((cat) => {
              const productCount = products.filter((p) => p.categoryId === cat.id).length;
              const liveCount = products.filter((p) => p.categoryId === cat.id && p.status === 'active').length;
              const catTitle = isBn ? cat.nameBn : cat.nameEn || cat.nameBn;
              return (
                <div
                  key={cat.id}
                    className="min-w-0 rounded-lg border border-border bg-surface p-4 flex flex-col justify-between [overflow-wrap:anywhere]"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] text-muted">
                        {isBn ? 'অর্ডার:' : 'Order:'} #{formatLocaleNumber(cat.sortOrder, locale)}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold uppercase border ${
                          cat.isActive
                            ? 'bg-success/10 text-ink border-success/40'
                            : 'bg-bg text-muted border-border'
                        }`}
                      >
                        {cat.isActive
                          ? isBn
                            ? 'সক্রিয়'
                            : 'Active'
                          : isBn
                          ? 'নিষ্ক্রিয়'
                          : 'Inactive'}
                      </span>
                    </div>
                    <h2 className="font-bold text-ink text-sm">{catTitle}</h2>
                    <p className="text-xs font-mono text-muted">
                      {isBn ? cat.nameEn : cat.nameBn} ({cat.slug})
                    </p>
                    <p className="text-xs text-muted leading-relaxed line-clamp-2">
                      {isBn ? cat.descriptionBn : cat.descriptionEn || cat.descriptionBn}
                    </p>
                  </div>

                  <div className="pt-4 mt-4 border-t border-border flex items-center justify-between gap-2">
                    <button type="button" onClick={() => openProducts({ category: cat.id })} className="min-h-11 text-left text-xs font-semibold text-ink hover:underline">
                      {formatLocaleNumber(productCount, locale)}{' '}
                      {isBn
                        ? 'টি পণ্য সংযুক্ত'
                        : productCount === 1
                        ? 'product linked'
                        : 'products linked'}
                      <span className="block text-muted">{formatLocaleNumber(liveCount, locale)} {isBn ? 'টি লাইভ' : 'live'}</span>
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => openCategoryModal(cat)}
                        aria-label={isBn ? `${catTitle} এডিট করুন` : `Edit ${catTitle}`}
                        className="min-h-11 px-3 py-1.5 text-xs border border-border hover:border-ink transition-colors text-ink font-medium"
                      >
                        {isBn ? 'এডিট করুন' : 'Edit'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'reviews' && (
        <div data-focus-target={focusTargetAttr('section', 'catalog-reviews')}>
        <StudioReviews idPrefix={idPrefix} locale={locale} reviews={moderatedReviews} products={products}
          categories={categoryById} vendors={vendorById} productId={reviewProductId} setProductId={setReviewProductId}
          busyId={moderatingReviewId} canModerate={canModerateReviews} onModerate={handleModerateReview}
          onInspect={setInspectProduct} />
        </div>
      )}

      {activeTab === 'connectivity' && (
        <section id={`${idPrefix}-panel-connectivity`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-connectivity`} className="space-y-4">
          <header className="rounded-lg border border-border bg-surface p-4">
            <h2 className="font-display text-xl font-bold text-ink">{isBn ? 'ক্যাটালগ স্বাস্থ্য' : 'Catalog Health'}</h2>
            <p className="mt-1 text-sm text-muted">{isBn ? 'সক্রিয় ও ড্রাফট পণ্যের একক, ছবি, ভেন্ডর ও ক্যাটাগরি যাচাই করুন। এটি অর্ডার বা কুরিয়ার সংযোগের পরীক্ষা নয়।' : 'Check sales units, images, vendor and category links for live and draft products. This is not an order or courier connectivity test.'}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(['issues', 'all'] as const).map((filter) => <button key={filter} type="button" aria-pressed={healthFilter === filter} onClick={() => setHealthFilter(filter)} className="min-h-11 rounded-md border border-border px-3 text-xs font-semibold text-ink aria-pressed:border-ink">
                {filter === 'issues' ? (isBn ? 'সমস্যা আছে' : 'Needs attention') : (isBn ? 'সব পণ্য' : 'All checked')} ({formatLocaleNumber(filter === 'issues' ? flaggedCount : catalogHealth.length, locale)})
              </button>)}
            </div>
          </header>
          {(healthFilter === 'issues' ? flaggedCount : catalogHealth.length) === 0 && <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">{isBn ? 'এই তালিকায় কোনো পণ্য নেই।' : 'No products match this view.'}</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            {catalogHealth.filter(({ issues }) => healthFilter === 'all' || issues.length > 0).map(({ product, category, vendor, issues }) => (
              <article key={product.productId} className="min-w-0 space-y-2 rounded-lg border border-border bg-surface p-4 text-xs">
                <h3 className="break-words font-bold text-ink">{isBn ? product.nameBn : product.nameEn || product.nameBn}</h3>
                <p className="break-words text-muted">{[category && (isBn ? category.nameBn : category.nameEn), vendor?.vendorCode, salesUnitDisplay(product, locale)].filter(Boolean).join(' · ')}</p>
                {issues.length > 0 ? <ul className="list-disc space-y-1 pl-4 text-warning-ink">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : <p className="text-success-ink">{isBn ? 'এই পরীক্ষায় সমস্যা নেই' : 'No issues in these checks'}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setInspectProduct(product)} className="min-h-11 rounded-md border border-border px-3 font-semibold text-ink">{isBn ? 'বিস্তারিত' : 'Inspect product'}</button>
                  {isSuperAdmin && <button type="button" onClick={() => handleEditProduct(product)} className="min-h-11 rounded-md border border-border px-3 font-semibold text-ink">{isBn ? 'এডিট করুন' : 'Edit product'}</button>}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* MODAL 1: PRODUCT ADD / EDIT DRAWER */}
      {isEditorOpen && editingProduct && (
        <div
          style={{ top: bannerOffsetPx }}
          className="fixed inset-x-0 bottom-0 z-50 bg-black/60 flex items-stretch justify-end"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${idPrefix}-editor-title`}
            style={{ height: `calc(100dvh - ${bannerOffsetPx}px)` }}
            className="w-full max-w-4xl bg-surface border-l border-border p-4 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] overflow-y-auto space-y-6"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
              <div>
                <h2 id={`${idPrefix}-editor-title`} className="text-base font-bold text-ink">
                  {editingProduct.productId
                    ? isBn
                      ? 'পণ্য তথ্য এডিট করুন'
                      : 'Edit Product'
                    : isBn
                    ? 'নতুন পণ্য যুক্ত করুন'
                    : 'Add New Product'}
                </h2>
                <p className="text-xs text-muted">
                  {isBn
                    ? '৩-স্তরীয় পয়সা প্রাইসিং ক্যালকুলেটর, মাল্টি-ভ্যারিয়েন্ট SKU এবং ওয়্যারহাউস স্টক'
                    : '3-tier Poisha pricing calculator, multi-variant SKU and warehouse inventory'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                aria-label={isBn ? 'পণ্য সম্পাদক বন্ধ করুন' : 'Close product editor'}
                className="min-h-11 min-w-11 flex items-center justify-center text-muted hover:text-ink transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {editorError && (
              <div
                role="alert"
                className="p-3 text-xs font-medium border bg-danger/10 border-danger/30 text-danger"
              >
                {editorError}
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="space-y-6 text-xs">
              {/* Section 1: Basic Details */}
              <div className="space-y-4">
                <h3 className="font-bold uppercase text-[11px] tracking-wider text-muted">
                  {isBn ? '১. সাধারণ তথ্য ও আইডেন্টিফিকেশন' : '1. General Information & Identification'}
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-name-bn`} className="block font-semibold text-ink">
                      {isBn ? 'পণ্যের নাম (বাংলা) *' : 'Product Name (Bangla) *'}
                    </label>
                    <input
                      id={`${idPrefix}-prod-name-bn`}
                      type="text"
                      required
                      maxLength={160}
                      placeholder="যেমন: প্রিমিয়াম জামদানি শাড়ি"
                      value={editingProduct.nameBn}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, nameBn: e.target.value })
                      }
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-name-en`} className="block font-semibold text-ink">
                      {isBn ? 'পণ্যের নাম (ইংরেজি) *' : 'Product Name (English) *'}
                    </label>
                    <input
                      id={`${idPrefix}-prod-name-en`}
                      type="text"
                      required
                      maxLength={160}
                      placeholder="e.g. Premium Handloom Jamdani Saree"
                      value={editingProduct.nameEn}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, nameEn: e.target.value })
                      }
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-category`} className="block font-semibold text-ink">
                      {isBn ? 'ক্যাটাগরি নির্বাচন করুন *' : 'Select Category *'}
                    </label>
                    <select
                      id={`${idPrefix}-prod-category`}
                      required
                      value={editingProduct.categoryId}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, categoryId: e.target.value })
                      }
                      className={INPUT_CLASS}
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {isBn ? c.nameBn : c.nameEn} ({isBn ? c.nameEn : c.nameBn})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-vendor`} className="block font-semibold text-ink">
                      {isBn ? 'ভেন্ডর / প্রস্তুতকারক *' : 'Vendor / Manufacturer *'}
                    </label>
                    <select
                      id={`${idPrefix}-prod-vendor`}
                      required
                      value={editingProduct.vendorId}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, vendorId: e.target.value })
                      }
                      className={INPUT_CLASS}
                    >
                      {vendors.map((v) => (
                        <option key={v.vendorId} value={v.vendorId}>
                          {isBn ? v.businessNameBn : v.businessNameEn} ({v.vendorCode}
                          {v.status !== 'active' ? (isBn ? ' · নিষ্ক্রিয়' : ' · Inactive') : ''})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-commission`} className="block font-semibold text-ink">
                      {isBn ? 'পণ্যের কমিশন (%) *' : 'Product commission (%) *'}
                    </label>
                    <input
                      id={`${idPrefix}-prod-commission`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      max="100"
                      step="0.01"
                      required={!editingProduct.productId}
                      value={editingProduct.commissionPercent}
                      onChange={(event) => setEditingProduct({ ...editingProduct, commissionPercent: event.target.value })}
                      className={INPUT_CLASS}
                    />
                    <p className="text-[11px] text-muted">{isBn ? 'এই হার সাপ্লায়ার প্রদেয়ের ওপর প্রয়োগ করে নিয়মিত মূল্যের প্রস্তাব দেয়। নিজে দেওয়া নিয়মিত বা অফার মূল্য অগ্রাধিকার পায়।' : 'Applied to supplier payable to suggest the regular price. An entered regular or offer price takes priority.'}</p>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-status`} className="block font-semibold text-ink">
                      {isBn ? 'ক্যাটালগ স্ট্যাটাস *' : 'Catalog Status *'}
                    </label>
                    <select
                      id={`${idPrefix}-prod-status`}
                      value={editingProduct.status}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          status: e.target.value as 'active' | 'draft' | 'archived',
                        })
                      }
                      className={INPUT_CLASS}
                    >
                      <option value="active">{isBn ? 'সক্রিয় (Active)' : 'Active'}</option>
                      <option value="draft">{isBn ? 'ড্রাফট (Draft)' : 'Draft'}</option>
                      <option value="archived">{isBn ? 'আর্কাইভড (Archived)' : 'Archived'}</option>
                    </select>
                    <p
                      className={`text-[11px] leading-snug ${
                        editingProduct.status === 'active' ? 'text-muted' : 'text-ink font-medium'
                      }`}
                    >
                      {editingProduct.status === 'active'
                        ? isBn
                          ? 'সক্রিয় পণ্য ওয়েবসাইটে দেখা যাবে।'
                          : 'Active products are visible on the website.'
                        : editingProduct.status === 'draft'
                        ? isBn
                          ? 'ড্রাফট পণ্য ওয়েবসাইটে দেখা যাবে না — লাইভ করতে ‘সক্রিয়’ বেছে নিন।'
                          : 'Draft products stay hidden — choose Active to make it live.'
                        : isBn
                        ? 'আর্কাইভড পণ্য স্টোরফ্রন্টে দেখা যাবে না (ইতিহাস সংরক্ষিত থাকে)।'
                        : 'Archived products are hidden from the storefront (history is kept).'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-desc-bn`} className="block font-semibold text-ink">
                      {isBn ? 'পণ্যের বিবরণ (বাংলা) *' : 'Product Description (Bangla) *'}
                    </label>
                    <textarea
                      id={`${idPrefix}-prod-desc-bn`}
                      rows={3}
                      required
                      maxLength={4000}
                      placeholder="পণ্যের গুণগত মান, সুতা, তৈরির বিবরণ ইত্যাদি..."
                      value={editingProduct.descriptionBn}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, descriptionBn: e.target.value })
                      }
                      className={`${INPUT_CLASS} leading-relaxed`}
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor={`${idPrefix}-prod-desc-en`} className="block font-semibold text-ink">
                      {isBn ? 'পণ্যের বিবরণ (ইংরেজি)' : 'Product Description (English)'}
                    </label>
                    <textarea
                      id={`${idPrefix}-prod-desc-en`}
                      rows={3}
                      maxLength={4000}
                      placeholder="Material quality, craft details, dimensions..."
                      value={editingProduct.descriptionEn}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, descriptionEn: e.target.value })
                      }
                      className={`${INPUT_CLASS} leading-relaxed`}
                    />
                  </div>
                </div>

                {/* Product Flags */}
                <div className="space-y-3 pt-1">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <label
                      htmlFor={`${idPrefix}-prod-featured`}
                      className="flex min-h-11 items-center gap-2 cursor-pointer"
                    >
                      <input
                        id={`${idPrefix}-prod-featured`}
                        type="checkbox"
                        checked={editingProduct.isFeatured}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, isFeatured: e.target.checked })
                        }
                        className="w-4 h-4 rounded-none border border-border"
                      />
                      <span className="font-semibold text-ink">
                        {isBn ? 'হোমপেজে ফিচার্ড পণ্য হিসেবে দেখান' : 'Feature on homepage'}
                      </span>
                    </label>

                    <label
                      htmlFor={`${idPrefix}-prod-free-delivery`}
                      className="flex min-h-11 items-center gap-2 cursor-pointer"
                    >
                      <input
                        id={`${idPrefix}-prod-free-delivery`}
                        type="checkbox"
                        checked={editingProduct.isFreeDelivery}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, isFreeDelivery: e.target.checked })
                        }
                        className="w-4 h-4 rounded-none border border-border"
                      />
                      <span className="font-semibold text-ink">
                        {isBn ? 'ফ্রি ডেলিভারি প্রযোজ্য' : 'Eligible for free delivery'}
                      </span>
                    </label>
                  </div>

                  <div className="pt-2 border-t border-border/50 space-y-2">
                    <label
                      htmlFor={`${idPrefix}-prod-advance-courier`}
                      className="flex min-h-11 items-center gap-2 cursor-pointer"
                    >
                      <input
                        id={`${idPrefix}-prod-advance-courier`}
                        type="checkbox"
                        checked={Boolean(editingProduct.requiresAdvanceCourierCharge)}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            requiresAdvanceCourierCharge: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded-none border border-border"
                      />
                      <span className="font-semibold text-ink">
                        {isBn
                          ? 'অগ্রিম কুরিয়ার চার্জ বাধ্যতামূলক'
                          : 'Require advance courier charge'}
                      </span>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="পণ্য অনুমোদন ও ডেলিভারি সুইচসমূহ (On / Off)"
                        titleEn="Product Visibility & Delivery Switches (On / Off)"
                        descriptionBn="হোমপেজ ফিচার্ড, ফ্রি ডেলিভারি এবং অগ্রিম কুরিয়ার চার্জ—এই ৩টি অন/অফ সুইচ দিয়ে পণ্যের প্রমোশন ও চেকআউট পেমেন্ট নিয়ম সেট করা হয়।"
                        descriptionEn="Controls homepage featured placement, product-level free delivery, and mandatory advance courier charge at checkout."
                        whereItWorksBn="পণ্য যোগ বা এডিট ফর্মের 'ক্যাটালগ স্ট্যাটাস ও ফ্ল্যাগ' অংশে এবং সরাসরি স্টোরফ্রন্টের হোমপেজ ও চেকআউট পেজে কাজ করে।"
                        whereItWorksEn="Operates inside the Product Editor drawer and directly governs storefront homepage placement and checkout payment rules."
                        onOffBehaviorBn="১. হোমপেজে ফিচার্ড: অন (On) করলে হোমপেজের শীর্ষ তালিকায় দেখাবে, অফ (Off) করলে শুধু সাধারণ ক্যাটাগরিতে থাকবে। ২. ফ্রি ডেলিভারি: অন (On) করলে এই পণ্যে ডেলিভারি চার্জ ৳০ হবে। ৩. অগ্রিম কুরিয়ার চার্জ: অন (On) করলে কাস্টমারকে অর্ডার কনফার্ম করতে ডেলিভারি চার্জ ও নির্ধারিত ডিপোজিট অগ্রিম দিতে হবে।"
                        onOffBehaviorEn="1. Feature on homepage: On pins product to homepage featured grid; Off keeps it in standard catalog. 2. Free delivery: On sets delivery fee to ৳0. 3. Advance courier charge: On requires customer to pay delivery fee + optional deposit upfront."
                        impactBn="চেকআউট পেজের পেমেন্ট শর্ত, ফেক অর্ডার রিস্ক কমানো এবং হোমপেজ কনভার্শনে সরাসরি প্রভাব ফেলে।"
                        impactEn="Directly affects checkout payment requirements, fake-order risk reduction, and homepage conversion."
                      />
                    </label>
                    <p className="text-[11px] text-muted">
                      {isBn
                        ? 'এই পণ্যটি কার্টে থাকলে গ্রাহককে ডেলিভারি চার্জ ও নির্ধারিত ডিপোজিট অগ্রিম প্রদান করতে হবে।'
                        : 'When this product is in the cart, customers pay the delivery fee and optional deposit in advance.'}
                    </p>

                    {editingProduct.requiresAdvanceCourierCharge && (
                      <div className="p-3 border border-warning/40 bg-warning/10 space-y-1.5">
                        <label
                          htmlFor={`${idPrefix}-prod-advance-deposit`}
                          className="block text-[11px] font-bold text-ink"
                        >
                          {isBn
                            ? 'অতিরিক্ত অগ্রিম ডিপোজিট (ঐচ্ছিক ৳ BDT):'
                            : 'Extra Advance Deposit (optional ৳ BDT):'}
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-ink" aria-hidden="true">
                            ৳
                          </span>
                          <input
                            id={`${idPrefix}-prod-advance-deposit`}
                            type="number"
                            min={0}
                            step={10}
                            value={
                              editingProduct.customAdvanceDepositPoisha
                                ? Math.round(editingProduct.customAdvanceDepositPoisha / 100)
                                : 0
                            }
                            onChange={(e) =>
                              setEditingProduct({
                                ...editingProduct,
                                customAdvanceDepositPoisha: Math.round(
                                  Math.max(0, Number(e.target.value) || 0) * 100
                                ),
                              })
                            }
                            className="w-36 min-h-11 lg:min-h-0 px-2.5 py-1.5 text-base lg:text-xs border border-border bg-bg text-ink font-mono font-bold"
                            placeholder="0"
                          />
                          <span className="text-[11px] text-ink">
                            {isBn
                              ? '(ডেলিভারি চার্জের অতিরিক্ত অ্যাডভান্স হিসেবে জমা হবে)'
                              : '(Added on top of the advance delivery charge)'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <fieldset className="space-y-3 rounded-lg border border-border bg-surface p-4">
                <legend className="px-1 font-bold text-ink">{isBn ? 'বিক্রির একক ও স্টক' : 'Sales unit & inventory'}</legend>
                <p className="text-xs text-muted">{isBn ? 'দাম, স্টক ও কার্টের পরিমাণ এই এককে গণনা হবে। কুরিয়ারের প্যাকেটের ওজন আলাদা; একক বদলালে স্টকের সংখ্যা নিজে থেকে রূপান্তর হবে না।' : 'Price, stock and cart quantity count these sellable units. Packed shipping weight is separate. Changing this unit does not convert existing stock.'}</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="min-w-0 space-y-1 text-xs font-semibold text-ink">
                    <span>{isBn ? 'বিক্রির একক' : 'Sales unit'}</span>
                    <select id={`${idPrefix}-sales-unit`} className={INPUT_CLASS} value={editingProduct.salesUnit} onChange={(event) => setEditingProduct({ ...editingProduct, salesUnit: event.target.value as SalesUnit | '' })}>
                      {!editingProduct.salesUnit && <option value="">{isBn ? 'আগের পণ্য · একক দেওয়া হয়নি' : 'Legacy product · unit not set'}</option>}
                      {UNIT_GROUPS.map((group) => <optgroup key={group.en} label={isBn ? group.bn : group.en}>
                        {group.units.map((unit) => <option key={unit} value={unit}>{salesUnitOption(unit, isBn)}</option>)}
                      </optgroup>)}
                    </select>
                  </label>
                  <label className="min-w-0 space-y-1 text-xs font-semibold text-ink">
                    <span>{isBn ? 'প্রদর্শনের লেবেল · ঐচ্ছিক' : 'Display label · optional'}</span>
                    <input className={INPUT_CLASS} maxLength={32} disabled={!editingProduct.salesUnit} value={editingProduct.salesUnitLabel} placeholder={isBn ? 'যেমন: ১০ পিসের প্যাক' : 'e.g. pack of 10'} onChange={(event) => setEditingProduct({ ...editingProduct, salesUnitLabel: event.target.value })} />
                  </label>
                  <label className="min-w-0 space-y-1 text-xs font-semibold text-ink">
                    <span>{isBn ? 'কম স্টকের সীমা' : 'Low-stock threshold'}</span>
                    <input className={INPUT_CLASS} type="number" min={0} max={100000} required value={editingProduct.lowStockThreshold} onChange={(event) => setEditingProduct({ ...editingProduct, lowStockThreshold: Number(event.target.value) })} />
                  </label>
                </div>
              </fieldset>

              {/* Section 2: Multi-Variant & 3-Tier Poisha Pricing */}
              <div className="space-y-4 pt-4 border-t border-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold uppercase text-[11px] tracking-wider text-muted flex items-center gap-1.5">
                      <span>
                        {isBn
                          ? '২. ভ্যারিয়েন্ট, SKU ও ৩-স্তরীয় প্রাইসিং ম্যাট্রিক্স'
                          : '2. Variants, SKU & 3-Tier Pricing Matrix'}
                      </span>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="৩-স্তরীয় পয়সা প্রাইসিং ও ভ্যারিয়েন্ট স্টক ম্যাট্রিক্স"
                        titleEn="3-Tier Poisha Pricing & Variant Stock Matrix"
                        descriptionBn="প্রতিটি ভ্যারিয়েন্টের (সাইজ/রং) জন্য সাপ্লায়ারের উৎপাদন খরচ, সাপ্লায়ারের লাভ এবং প্ল্যাটফর্মের মার্জিন আলাদাভাবে হিসাব করে স্বয়ংক্রিয়ভাবে বিক্রয় মূল্য ও ভেন্ডর পাওনা নির্ধারণ করে।"
                        descriptionEn="Calculates final sale price and vendor payable automatically from Supplier Cost, Supplier Profit, and Platform Margin for each variant."
                        whereItWorksBn="প্রোডাক্ট এডিটর ড্রয়ারের ভ্যারিয়েন্ট সেকশন, ওয়েবসাইটের প্রোডাক্ট পেজ এবং অর্ডার ডেলিভারির পর ভেন্ডর এসক্রো লেজারে কাজ করে।"
                        whereItWorksEn="Works across the Product Editor variant matrix, storefront product page, and post-delivery vendor escrow ledger."
                        onOffBehaviorBn="• নতুন ভ্যারিয়েন্ট যোগ করলে সাথে সাথে প্রথমিক স্টক বসানো যায়। • ইতিমধ্যে সংরক্ষিত ভ্যারিয়েন্টের স্টক এখান থেকে সরাসরি পাল্টানো লক (Read-only) থাকে যেন স্টকের অডিট ইতিহাস নষ্ট না হয়; স্টক বাড়াতে ভেন্ডর স্টক চালান (Consignment Intake) ব্যবহার করুন।"
                        onOffBehaviorEn="• New variants allow initial stock entry. • Saved variants lock direct stock edits (read-only) to preserve audit integrity; use Consignment Stock Intake to add stock."
                         formulaBn="সাপ্লায়ার প্রদেয় = খরচ + লাভ। বিক্রয় মূল্য = অফার মূল্য থাকলে সেটি, অন্যথায় নিয়মিত মূল্য। প্ল্যাটফর্ম মার্জিন = বিক্রয় মূল্য − সাপ্লায়ার প্রদেয়।"
                         formulaEn="Supplier payable = cost + profit. Selling price = offer price when set, otherwise regular price. Platform margin = selling price minus supplier payable."
                         impactBn="অফার মার্জিন কমাতে পারে, তবে সাপ্লায়ারের প্রদেয় কমায় না।"
                         impactEn="An offer can reduce the margin but does not change the supplier payable."
                      />
                    </h3>
                    <p className="text-[11px] text-muted">
                      {isBn
                         ? 'সাধারণ পণ্যের জন্য একটি বিক্রির অপশন যথেষ্ট। সাইজ বা রং অনুযায়ী আলাদা SKU, মূল্য বা স্টক দরকার হলে ভ্যারিয়েন্ট যোগ করুন।'
                         : 'One sellable option is enough for a simple product. Add variants when size or colour needs a separate SKU, price or stock count.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const newSku = `BG-${Date.now().toString().slice(-4)}`;
                      setEditingProduct({
                        ...editingProduct,
                        variants: [
                          ...editingProduct.variants,
                          {
                            ...DEFAULT_VARIANT,
                            publicSku: newSku,
                            internalVendorSku: `VND-${newSku}`,
                            titleBn: `ভ্যারিয়েন্ট ${editingProduct.variants.length + 1}`,
                            titleEn: `Variant ${editingProduct.variants.length + 1}`,
                          },
                        ],
                      });
                    }}
                    className="flex min-h-11 items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-3 py-1.5 font-semibold text-ink transition-colors hover:bg-bg"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    {isBn ? 'নতুন ভ্যারিয়েন্ট' : 'Add Variant'}
                  </button>
                </div>

                <div className="space-y-4">
                  {editingProduct.variants.map((variant, vIdx) => {
                    const isExistingVariant = Boolean(variant.variantId);
                    const payableBdt =
                      (Math.round(Number(variant.supplierCostBdt || 0) * 100) + Math.round(Number(variant.supplierProfitBdt || 0) * 100)) / 100;
                    const originalProduct = products.find((product) => product.productId === editingProduct.productId);
                    const originalVariant = originalProduct?.variants.find((entry) => entry.variantId === variant.variantId);
                    let previewBp: number | null = null;
                    try { previewBp = productCommissionBp(editingProduct.commissionPercent); } catch { /* Invalid rate is shown on save. */ }
                    const unchangedPricing = originalVariant &&
                      originalProduct?.commissionOverrideBp === previewBp &&
                      originalVariant.supplierCostPoisha === Math.round(Number(variant.supplierCostBdt) * 100) &&
                      originalVariant.supplierProfitPoisha === Math.round(Number(variant.supplierProfitBdt) * 100);
                    const marginBdt = unchangedPricing
                      ? originalVariant.platformMarginPoisha / 100
                      : previewBp !== null
                        ? productMarginPoisha(variant.supplierCostBdt, variant.supplierProfitBdt, previewBp) / 100
                        : variant.platformMarginBdt;
                    const suggestedPrice = Math.round((payableBdt + marginBdt) * 100) / 100;
                    const finalSalePriceBdt = Number(variant.offerPriceBdt || variant.regularPriceBdt || suggestedPrice);
                    const unitLabel = salesUnitDisplay({ ...editingProduct, salesUnit: editingProduct.salesUnit || undefined }, locale);
                    const vPrefix = `${idPrefix}-v-${vIdx}`;

                    return (
                      <div
                        key={variant.variantId ?? `new-${vIdx}`}
                        data-focus-target={variant.variantId ? focusTargetAttr('variant', variant.variantId) : undefined}
                        className={VARIANT_CARD_CLASS}
                      >
                        <div className="flex items-center justify-between pb-2 border-b border-border">
                          <span className="font-bold text-ink text-xs">
                            {isBn ? `ভ্যারিয়েন্ট #${vIdx + 1}:` : `Variant #${vIdx + 1}:`}{' '}
                            {(isBn ? variant.titleBn : variant.titleEn || variant.titleBn) ||
                              (isBn ? 'নামহীন' : 'Untitled')}
                          </span>
                          {editingProduct.variants.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct({
                                  ...editingProduct,
                                  variants: editingProduct.variants.filter((_, idx) => idx !== vIdx),
                                });
                              }}
                              className="min-h-11 px-2 text-danger hover:underline text-xs flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              {isBn ? 'রিমুভ' : 'Remove'}
                            </button>
                          )}
                        </div>

                        {/* Title, SKUs & Weight */}
                        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-title-bn`} className="block text-[11px] font-semibold text-ink">
                              {isBn ? 'ভ্যারিয়েন্ট নাম (বাংলা) *' : 'Variant Name (Bangla) *'}
                            </label>
                            <input
                              id={`${vPrefix}-title-bn`}
                              type="text"
                              required
                              maxLength={120}
                              value={variant.titleBn}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx ? { ...item, titleBn: e.target.value } : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className={VARIANT_INPUT_CLASS}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-title-en`} className="block text-[11px] font-semibold text-ink">
                              {isBn ? 'ভ্যারিয়েন্ট নাম (ইংরেজি)' : 'Variant Name (English)'}
                            </label>
                            <input
                              id={`${vPrefix}-title-en`}
                              type="text"
                              maxLength={120}
                              value={variant.titleEn}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx ? { ...item, titleEn: e.target.value } : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className={VARIANT_INPUT_CLASS}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-public-sku`} className="block text-[11px] font-semibold text-ink">
                              {isBn ? 'পাবলিক SKU *' : 'Public SKU *'}
                            </label>
                            <input
                              id={`${vPrefix}-public-sku`}
                              type="text"
                              required
                              maxLength={64}
                              placeholder="e.g. BG-JAM-01"
                              value={variant.publicSku}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx ? { ...item, publicSku: e.target.value } : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className={`${VARIANT_INPUT_CLASS} font-mono`}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-vendor-sku`} className="block text-[11px] font-semibold text-ink">
                              {isBn ? 'ইন্টারনাল ভেন্ডর SKU' : 'Private Supplier SKU'}
                            </label>
                            <input
                              id={`${vPrefix}-vendor-sku`}
                              type="text"
                              maxLength={64}
                              placeholder="e.g. VND-JAM-CRIMSON"
                              value={variant.internalVendorSku}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx
                                    ? { ...item, internalVendorSku: e.target.value }
                                    : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className={`${VARIANT_INPUT_CLASS} font-mono`}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-weight`} className="block text-[11px] font-semibold text-ink">
                              {isBn ? 'কুরিয়ার প্যাকেটের ওজন *' : 'Packed shipping weight *'}
                            </label>
                            <WeightUnitInput
                              id={`${vPrefix}-weight`}
                              required
                              grams={variant.weightGrams}
                              onGramsChange={(grams) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx
                                    ? { ...item, weightGrams: grams }
                                    : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              locale={isBn ? 'bn' : 'en'}
                              minGrams={100}
                              maxGrams={100000}
                              inputClassName={`${VARIANT_INPUT_CLASS} font-mono`}
                              selectClassName="shrink-0 cursor-pointer rounded-[var(--radius-md)] border border-border bg-bg px-1.5 py-1.5 text-base text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15 lg:text-xs"
                            />
                          </div>
                        </div>

                        {/* 3-Tier Pricing Calculator Fields */}
                         <div className="grid grid-cols-2 gap-2.5 rounded-[var(--radius-md)] border border-border bg-surface p-3 text-xs md:grid-cols-4">
                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-cost`} className="block text-[10px] text-muted font-semibold">
                              {isBn ? '১. সাপ্লায়ার খরচ (৳)' : '1. Supplier Cost (৳)'}
                            </label>
                            <input
                              id={`${vPrefix}-cost`}
                              type="number"
                              required
                              min={0}
                               step="0.01"
                              value={variant.supplierCostBdt}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx
                                    ? { ...item, supplierCostBdt: Number(e.target.value) }
                                    : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className="w-full px-2 py-1.5 bg-bg border border-border text-ink font-mono text-base lg:text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-profit`} className="block text-[10px] text-muted font-semibold">
                              {isBn ? '২. সাপ্লায়ার লাভ (৳)' : '2. Supplier Profit (৳)'}
                            </label>
                            <input
                              id={`${vPrefix}-profit`}
                              type="number"
                              required
                              min={0}
                              step="0.01"
                              value={variant.supplierProfitBdt}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx
                                    ? { ...item, supplierProfitBdt: Number(e.target.value) }
                                    : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className="w-full px-2 py-1.5 bg-bg border border-border text-ink font-mono text-base lg:text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[10px] text-ink font-bold">
                              {isBn ? 'সাপ্লায়ার প্রদেয় (স্বয়ংক্রিয়)' : 'Supplier Payable'}
                            </span>
                            <div className="px-2 py-1.5 bg-bg border border-border text-ink font-mono font-bold">
                              ৳{formatLocaleNumber(payableBdt, locale)}
                            </div>
                          </div>

                           <div className="space-y-1">
                              <span className="block text-[10px] text-ink font-semibold">{isBn ? 'প্ল্যাটফর্ম মার্জিন (চার্জের আগে)' : 'Platform margin (before charges)'}</span>
                             <div className="px-2 py-1.5 bg-bg border border-border text-ink font-mono font-bold">{formatPoishaToBdt(Math.round((finalSalePriceBdt - payableBdt) * 100), locale)}</div>
                           </div>

                          <div className="space-y-1">
                            <span className="block text-[10px] text-ink font-bold">
                              {isBn ? 'চূড়ান্ত বিক্রয় মূল্য' : 'Final Sale Price'}
                            </span>
                            <div className="rounded-[var(--radius-md)] border border-ink bg-bg px-2 py-1.5 font-mono font-bold text-ink">
                              {formatPoishaToBdt(Math.round(finalSalePriceBdt * 100), locale)}{unitLabel && ` / ${unitLabel}`}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-mrp`} className="block text-[10px] text-ink font-semibold">
                              {isBn ? 'নিয়মিত মূল্য (৳)' : 'Regular price (৳)'}
                            </label>
                            <input
                              id={`${vPrefix}-mrp`}
                              type="number"
                              min={0}
                              step="0.01"
                              value={variant.regularPriceBdt}
                              placeholder={String(suggestedPrice)}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx ? { ...item, regularPriceBdt: e.target.value } : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className="w-full rounded-[var(--radius-md)] border border-border bg-bg px-2 py-1.5 font-mono text-base text-ink lg:text-xs"
                            />
                            <p className="text-[10px] text-muted">{isBn ? 'খালি রাখলে কমিশনের নিয়মে হিসাব হবে।' : 'Leave blank to use the commission-based suggestion.'}</p>
                          </div>

                          <label className="min-w-0 space-y-1 text-[10px] font-semibold text-ink">
                            <span>{isBn ? 'অফার মূল্য (৳) · ঐচ্ছিক' : 'Offer price (৳) · optional'}</span>
                            <input className={VARIANT_INPUT_CLASS} type="number" min={0.01} step="0.01" value={variant.offerPriceBdt}
                              onChange={(event) => setEditingProduct({ ...editingProduct, variants: editingProduct.variants.map((item, idx) => idx === vIdx ? { ...item, offerPriceBdt: event.target.value } : item) })} />
                          </label>

                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-stock`} className="block text-[10px] text-muted font-semibold">
                              {isBn ? 'হাতে থাকা স্টক' : 'Stock on hand'}{unitLabel && ` (${unitLabel})`}
                            </label>
                            <input
                              id={`${vPrefix}-stock`}
                              type="number"
                              required
                              min={0}
                              readOnly={isExistingVariant}
                              aria-readonly={isExistingVariant ? 'true' : undefined}
                              aria-describedby={isExistingVariant ? `${vPrefix}-stock-hint` : undefined}
                              value={variant.stockOnHand}
                              onChange={(e) => {
                                if (isExistingVariant) return;
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx
                                    ? { ...item, stockOnHand: Number(e.target.value) }
                                    : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className={`w-full rounded-[var(--radius-md)] border border-border px-2 py-1.5 font-mono text-base font-bold focus:outline-none lg:text-xs ${
                                isExistingVariant
                                  ? 'cursor-not-allowed bg-surface text-muted'
                                  : 'bg-bg text-ink focus:border-ink focus:ring-2 focus:ring-ink/15'
                              }`}
                            />
                          </div>
                        </div>

                        {isExistingVariant && (
                          <p id={`${vPrefix}-stock-hint`} className="text-[11px] text-muted">
                            {isBn
                              ? 'সংরক্ষিত ভ্যারিয়েন্টের স্টক এখান থেকে পরিবর্তন করা যাবে না — অডিট কারণসহ ইনভেন্টরি সমন্বয় প্যানেল ব্যবহার করুন।'
                              : 'Stock on saved variants is read-only here — use reason-logged Inventory Adjustment to change stock.'}
                          </p>
                        )}

                         <details className="rounded-md border border-border p-3">
                           <summary className="cursor-pointer font-semibold text-ink">{isBn ? 'সাইজ, রং ও আলাদা ছবি · ঐচ্ছিক' : 'Size, colour and variant image · optional'}</summary>
                         <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-image-url`} className="block text-[11px] font-semibold text-ink">
                              {isBn ? 'ভ্যারিয়েন্ট ছবি' : 'Variant image'}
                            </label>
                            <div className="flex items-start gap-2">
                              {variant.imageUrl.trim() && (
                                <img
                                  src={productImageUrl(variant.imageUrl)}
                                  onError={productImageFallback}
                                  alt={isBn ? `ভ্যারিয়েন্ট ${vIdx + 1}-এর ছবি` : `Variant ${vIdx + 1} image`}
                                  className="h-14 w-14 shrink-0 rounded-[var(--radius-md)] border border-border object-cover"
                                />
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <input
                                  id={`${vPrefix}-image-url`}
                                  type="url"
                                  placeholder="https://..."
                                  value={variant.imageUrl}
                                  onChange={(e) => {
                                    const copy = editingProduct.variants.map((item, idx) =>
                                      idx === vIdx ? { ...item, imageUrl: e.target.value } : item
                                    );
                                    setEditingProduct({ ...editingProduct, variants: copy });
                                  }}
                                  className={`${VARIANT_INPUT_CLASS} font-mono`}
                                />
                                <input
                                  id={`${vPrefix}-image-file`}
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="sr-only"
                                  disabled={mediaBusy || !editingProduct.productId || !variant.variantId}
                                  onChange={(event) => {
                                    const file = event.currentTarget.files?.[0];
                                    if (file && variant.variantId) void uploadImages([file], variant.variantId);
                                    event.currentTarget.value = '';
                                  }}
                                />
                                <label
                                  htmlFor={`${vPrefix}-image-file`}
                                  aria-disabled={mediaBusy || !editingProduct.productId || !variant.variantId}
                                  className={`inline-flex min-h-11 cursor-pointer items-center rounded-[var(--radius-md)] border border-border px-3 text-[11px] font-semibold text-ink hover:bg-bg ${
                                    mediaBusy || !editingProduct.productId || !variant.variantId
                                      ? 'pointer-events-none opacity-50'
                                      : ''
                                  }`}
                                >
                                  {isBn ? 'এই ভ্যারিয়েন্টের ছবি আপলোড' : "Upload this variant's image"}
                                </label>
                                <p className="text-[10px] text-muted">
                                  {isBn ? 'প্রস্তাবিত: ১০৮০ × ১৩৫০ পিক্সেল (৪:৫)। অন্য অনুপাতের ছবির বাড়তি অংশ মাঝখান থেকে কেটে ফ্রেম ভরা হবে।' : 'Recommended: 1080 × 1350 px (4:5). Other aspect ratios are centre-cropped to fill the frame.'}
                                </p>
                                {(!editingProduct.productId || !variant.variantId) && (
                                  <p className="text-[10px] text-muted">
                                    {isBn
                                      ? 'পণ্যটি সংরক্ষণের পর এই ভ্যারিয়েন্টে ছবি আপলোড করা যাবে।'
                                      : 'Save the product to enable image upload for this variant.'}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-size`} className="block text-[11px] font-semibold text-ink">
                              {isBn ? 'সাইজ / পরিমাপ' : 'Size / Measurements'}
                            </label>
                            <input
                              id={`${vPrefix}-size`}
                              type="text"
                               maxLength={120}
                               placeholder="S, M, L, XL…"
                              value={variant.size}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx ? { ...item, size: e.target.value } : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className={VARIANT_INPUT_CLASS}
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor={`${vPrefix}-color`} className="block text-[11px] font-semibold text-ink">
                               {isBn ? 'রং / ফিনিশ' : 'Colour / finish'}
                            </label>
                            <input
                              id={`${vPrefix}-color`}
                              type="text"
                               maxLength={120}
                              value={variant.color}
                              onChange={(e) => {
                                const copy = editingProduct.variants.map((item, idx) =>
                                  idx === vIdx ? { ...item, color: e.target.value } : item
                                );
                                setEditingProduct({ ...editingProduct, variants: copy });
                              }}
                              className={VARIANT_INPUT_CLASS}
                            />
                           </div>
                         </div>
                         </details>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Product Specs & Gallery */}
              <div className="space-y-4 pt-4 border-t border-border">
                <h3 className="font-bold uppercase text-[11px] tracking-wider text-muted">
                  {isBn ? '৩. ইমেজ গ্যালারি ও স্পেসিফিকেশন টেবিল' : '3. Image Gallery & Specifications'}
                </h3>

                <div className="space-y-2">
                  <label htmlFor={`${idPrefix}-upload-file`} className="block font-semibold text-ink">
                    {isBn
                      ? 'মোবাইল বা কম্পিউটার থেকে ছবি যোগ করুন — একসাথে অনেকগুলো নির্বাচন করা যাবে'
                      : 'Upload from your phone or computer — select many at once'}
                  </label>
                  <input
                    id={`${idPrefix}-upload-file`}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    disabled={mediaBusy || !editingProduct.productId}
                    className="block w-full min-h-11 py-2 text-xs"
                    onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? []);
                      if (files.length > 0) void uploadImages(files, null);
                      event.currentTarget.value = '';
                    }}
                  />
                  <p className="text-xs text-muted">
                    {!editingProduct.productId
                      ? isBn
                        ? 'ছবি আপলোডের আগে পণ্যটি ড্রাফট হিসেবে সংরক্ষণ করুন।'
                        : 'Save the product as a draft before uploading images.'
                      : isBn
                      ? 'JPEG, PNG বা WebP; প্রতি ফাইল সর্বোচ্চ ৫ MB, একবারে সর্বোচ্চ ১২টি। আপনার আপলোড সঙ্গে সঙ্গে প্রকাশিত হয়; ভেন্ডরের আপলোডে অনুমোদন প্রয়োজন।'
                      : 'JPEG, PNG or WebP; up to 5 MB each, 12 at a time. Your uploads go live instantly; vendor uploads need approval.'}
                  </p>
                  <p className="text-xs text-muted">
                    {isBn ? 'প্রস্তাবিত: ১০৮০ × ১৩৫০ পিক্সেল (৪:৫, ফেসবুক পোর্ট্রেট পোস্ট)। অন্য অনুপাতের ছবির বাড়তি অংশ মাঝখান থেকে কেটে ফ্রেম ভরা হবে; মূল ফাইল নিজের কাছে রাখুন। ছোট ছবি বড় করলে মান কমতে পারে।' : 'Recommended: 1080 × 1350 px (4:5, Facebook portrait). Other aspect ratios are centre-cropped to fill the frame; keep your original file. Small images may lose quality when enlarged.'}
                  </p>
                  {uploadQueue.length > 0 && (
                    <ul className="space-y-1 text-xs" aria-live="polite">
                      {uploadQueue.map((entry) => (
                        <li key={entry.id} className="flex items-center gap-2">
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              entry.status === 'uploading' ? 'bg-amber-500 animate-pulse' : 'bg-red-500'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate font-mono">{entry.name}</span>
                          <span className={entry.status === 'error' ? 'text-red-600' : 'text-muted'}>
                            {entry.status === 'uploading'
                              ? isBn
                                ? 'আপলোড হচ্ছে…'
                                : 'Uploading…'
                              : entry.message ?? (isBn ? 'ব্যর্থ হয়েছে' : 'Failed')}
                          </span>
                          {entry.status === 'error' && (
                            <button
                              type="button"
                              className="underline"
                              onClick={() =>
                                setUploadQueue((queue) => queue.filter((item) => item.id !== entry.id))
                              }
                            >
                              {isBn ? 'সরান' : 'Dismiss'}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {isUploading && (
                    <button
                      type="button"
                      onClick={() => uploadController.current?.abort()}
                      className="min-h-11 px-2 text-xs underline"
                    >
                      {isBn ? 'আপলোড হচ্ছে… বাতিল করুন' : 'Uploading… Cancel'}
                    </button>
                  )}
                  {isSuperAdmin &&
                    stagedImages.filter((image) => image.productId === editingProduct.productId).length >
                      1 && (
                      <button
                        type="button"
                        disabled={mediaBusy}
                        onClick={() => void approveAllStaged()}
                        className="min-h-11 rounded-[var(--radius-md)] border border-border px-3 text-xs font-semibold text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {isBn
                          ? `সবগুলো অনুমোদন করুন (${stagedImages.filter((image) => image.productId === editingProduct.productId).length})`
                          : `Approve all (${stagedImages.filter((image) => image.productId === editingProduct.productId).length})`}
                      </button>
                    )}
                  <div className="flex flex-wrap gap-3">
                    {stagedImages
                      .filter((image) => image.productId === editingProduct.productId)
                      .map((image) => (
                        <div
                          key={image.assetId}
                          className="space-y-1 border border-border p-2 bg-bg"
                        >
                          <img
                            src={image.previewUrl}
                            alt={isBn ? 'অনুমোদনের অপেক্ষায় ছবি' : 'Image awaiting approval'}
                            className="h-24 w-24 object-contain"
                          />
                          {image.variantId && (
                            <p className="max-w-24 truncate text-[10px] text-muted">
                              {isBn ? 'ভ্যারিয়েন্টের জন্য' : 'For a variant'}
                            </p>
                          )}
                          {isSuperAdmin && (
                            <button
                              type="button"
                              disabled={mediaBusy}
                              onClick={() => void approveImage(image.assetId)}
                              className="min-h-11 px-2 text-xs underline text-ink"
                            >
                              {isBn ? 'পর্যালোচনা শেষে অনুমোদন করুন' : 'Review and approve'}
                            </button>
                          )}
                        </div>
                      ))}
                  </div>

                  <label htmlFor={`${idPrefix}-gallery-urls`} className="block font-semibold text-ink pt-1">
                    {isBn
                      ? 'ইমেজ গ্যালারি URL (প্রতি লাইনে একটি বা কমা দিয়ে আলাদা করুন)'
                      : 'Image Gallery URLs (one per line or comma-separated)'}
                  </label>
                  <textarea
                    id={`${idPrefix}-gallery-urls`}
                    rows={2}
                    value={imageUrlsDraft}
                    placeholder={
                      isBn ? 'প্রতি লাইনে একটি HTTPS ছবির লিংক' : 'One HTTPS image URL per line'
                    }
                    onChange={(e) => {
                      const value = e.target.value;
                      setImageUrlsDraft(value);
                      setEditingProduct({
                        ...editingProduct,
                        images: value
                          .split(/[,\n]/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                      });
                    }}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                  {editingProduct.images.length > 0 && (
                    <div tabIndex={0} role="region" className="flex gap-2 overflow-x-auto py-1">
                      {editingProduct.images.map((img, i) => (
                        <img
                          key={`${img}-${i}`}
                          src={productImageUrl(img)}
                          onError={productImageFallback}
                          alt={isBn ? `গ্যালারি ছবি ${i + 1}` : `Gallery image ${i + 1}`}
                          className="w-14 h-14 object-cover border border-border shrink-0"
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Specifications */}
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {isBn ? 'পণ্যের স্পেসিফিকেশন' : 'Product Specifications'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct({
                          ...editingProduct,
                          specs: [
                            ...editingProduct.specs,
                            { labelBn: '', labelEn: '', valueBn: '', valueEn: '' },
                          ],
                        })
                      }
                      className="min-h-11 px-2 text-xs font-semibold text-ink underline"
                    >
                      {isBn ? '+ নতুন স্পেসিফিকেশন' : '+ Add Specification'}
                    </button>
                  </div>

                  {editingProduct.specs.length === 0 ? (
                    <p className="text-xs text-muted">
                      {isBn
                        ? 'কোনো স্পেসিফিকেশন যোগ করা হয়নি।'
                        : 'No specifications added yet.'}
                    </p>
                  ) : (
                    editingProduct.specs.map((spec, sIdx) => (
                      <div key={sIdx} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-2 items-center">
                        <input
                          type="text"
                          aria-label={isBn ? `স্পেসিফিকেশন লেবেল বাংলা ${sIdx + 1}` : `Specification label Bangla ${sIdx + 1}`}
                          placeholder="লেবেল (যেমন: ফেব্রিক)"
                          value={spec.labelBn}
                          onChange={(e) => {
                            const copy = editingProduct.specs.map((item, idx) =>
                              idx === sIdx ? { ...item, labelBn: e.target.value } : item
                            );
                            setEditingProduct({ ...editingProduct, specs: copy });
                          }}
                          className={INPUT_CLASS}
                        />
                        <input
                          type="text"
                          aria-label={isBn ? `স্পেসিফিকেশন মান বাংলা ${sIdx + 1}` : `Specification value Bangla ${sIdx + 1}`}
                          placeholder="মান (যেমন: হ্যান্ডলুম)"
                          value={spec.valueBn}
                          onChange={(e) => {
                            const copy = editingProduct.specs.map((item, idx) =>
                              idx === sIdx ? { ...item, valueBn: e.target.value } : item
                            );
                            setEditingProduct({ ...editingProduct, specs: copy });
                          }}
                          className={INPUT_CLASS}
                        />
                        <input
                          type="text"
                          aria-label={isBn ? `স্পেসিফিকেশন লেবেল ইংরেজি ${sIdx + 1}` : `Specification label English ${sIdx + 1}`}
                          placeholder="Label (English)"
                          value={spec.labelEn}
                          onChange={(e) => {
                            const copy = editingProduct.specs.map((item, idx) =>
                              idx === sIdx ? { ...item, labelEn: e.target.value } : item
                            );
                            setEditingProduct({ ...editingProduct, specs: copy });
                          }}
                          className={`${INPUT_CLASS} font-mono`}
                        />
                        <input
                          type="text"
                          aria-label={isBn ? `স্পেসিফিকেশন মান ইংরেজি ${sIdx + 1}` : `Specification value English ${sIdx + 1}`}
                          placeholder="Value (English)"
                          value={spec.valueEn}
                          onChange={(e) => {
                            const copy = editingProduct.specs.map((item, idx) =>
                              idx === sIdx ? { ...item, valueEn: e.target.value } : item
                            );
                            setEditingProduct({ ...editingProduct, specs: copy });
                          }}
                          className={`${INPUT_CLASS} font-mono`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct({
                              ...editingProduct,
                              specs: editingProduct.specs.filter((_, idx) => idx !== sIdx),
                            });
                          }}
                          aria-label={isBn ? `স্পেসিফিকেশন ${sIdx + 1} সরান` : `Remove specification ${sIdx + 1}`}
                          className="min-h-11 min-w-11 inline-flex items-center justify-center border border-border bg-bg text-danger hover:border-danger"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="pt-6 border-t border-border flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  className="min-h-11 px-4 py-2 bg-surface text-ink border border-border hover:bg-bg transition-colors"
                >
                  {isBn ? 'বাতিল করুন' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  aria-busy={isSaving || undefined}
                  className="relative overflow-hidden min-h-11 px-6 py-2 bg-ink text-bg font-bold border border-ink hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  <SaveProgress active={isSaving} />
                  {isSaving
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving...'
                    : isBn
                    ? 'পণ্য ও ভ্যারিয়েন্ট সংরক্ষণ করুন'
                    : 'Save Product & Variants'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: PRODUCT LINKAGE SNAPSHOT */}
      {inspectProduct && (
        <div
          style={{ top: bannerOffsetPx }}
          className="fixed inset-x-0 bottom-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${idPrefix}-inspect-title`}
            style={{ maxHeight: `calc(100dvh - ${bannerOffsetPx}px - 2rem)` }}
            className="w-full max-w-3xl bg-surface border border-border p-4 sm:p-6 space-y-4 overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 id={`${idPrefix}-inspect-title`} className="font-bold text-ink text-base">
                  {isBn ? inspectProduct.nameBn : inspectProduct.nameEn || inspectProduct.nameBn}
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  {isBn
                    ? 'এগুলো বর্তমান পণ্যের সংরক্ষিত তথ্য; অন্যান্য সেবার কার্যকারিতা নিশ্চিত করে না।'
                    : 'These are fields from the current product snapshot; they do not verify downstream services.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                aria-label={isBn ? 'সংযোগ তথ্য বন্ধ করুন' : 'Close product linkage details'}
                className="min-h-11 min-w-11 flex items-center justify-center text-muted hover:text-ink shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-bg border border-border p-3">
              <div>
                <p className="text-muted">{isBn ? 'ভেন্ডর' : 'Vendor'}</p>
                <p className="font-semibold text-ink">
                  {inspectVendor
                    ? `${isBn ? inspectVendor.businessNameBn : inspectVendor.businessNameEn} (${inspectVendor.vendorCode})`
                    : inspectProduct.vendorBusinessName}
                </p>
                <p className="font-mono text-[11px] text-muted break-all">
                  {isBn ? 'ভেন্ডর আইডি:' : 'Vendor ID:'} {inspectProduct.vendorId}
                </p>
              </div>
              <div>
                <p className="text-muted">{isBn ? 'ক্যাটাগরি' : 'Category'}</p>
                <p className="font-semibold text-ink">
                  {inspectCategory
                    ? isBn
                      ? inspectCategory.nameBn
                      : inspectCategory.nameEn
                    : inspectProduct.categoryId}
                </p>
                <p className="font-mono text-[11px] text-muted break-all">
                  {isBn ? 'ক্যাটাগরি আইডি:' : 'Category ID:'} {inspectProduct.categoryId}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {inspectProduct.variants.map((variant) => (
                <div key={variant.variantId} className="border border-border p-3 text-xs space-y-1">
                  <p className="font-bold text-ink">
                    {isBn ? variant.titleBn : variant.titleEn || variant.titleBn}
                  </p>
                  <p className="font-mono">
                    {isBn ? 'পাবলিক SKU:' : 'Public SKU:'} {variant.publicSku}
                  </p>
                  <p>
                    {isBn ? 'অন-হ্যান্ড স্টক:' : 'Stock on hand:'}{' '}
                    {formatLocaleNumber(variant.stockOnHand, locale)}
                  </p>
                  <p>
                    {isBn ? 'রিজার্ভড স্টক:' : 'Reserved stock:'}{' '}
                    {formatLocaleNumber(variant.stockReserved, locale)}
                  </p>
                  <p>
                    {isBn ? 'ওজন (গ্রাম):' : 'Weight (grams):'}{' '}
                    {formatLocaleNumber(variant.weightGrams, locale)}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                className="min-h-11 px-4 py-2 bg-ink text-bg font-bold text-xs"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: ARCHIVE PRODUCT CONFIRMATION DIALOG */}
      {archiveTarget && (
        <div
          style={{ top: bannerOffsetPx }}
          className="fixed inset-x-0 bottom-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${idPrefix}-archive-title`}
            style={{ maxHeight: `calc(100dvh - ${bannerOffsetPx}px - 2rem)` }}
            className="w-full max-w-md bg-surface border border-border p-4 sm:p-6 space-y-4 overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <h2 id={`${idPrefix}-archive-title`} className="font-bold text-ink text-sm">
                {isBn ? 'পণ্য আর্কাইভ নিশ্চিত করুন' : 'Confirm Product Archive'}
              </h2>
              <button
                type="button"
                disabled={isArchiving}
                onClick={() => setArchiveTarget(null)}
                aria-label={isBn ? 'ডায়ালগ বন্ধ করুন' : 'Close archive confirmation'}
                className="min-h-11 min-w-11 flex items-center justify-center text-muted hover:text-ink shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs text-ink leading-relaxed">
              {isBn
                ? `আপনি কি নিশ্চিত যে "${archiveTarget.nameBn}" আর্কাইভ করতে চান? এটি স্টোরফ্রন্ট থেকে লুকানো হবে, তবে পূর্বের অর্ডার, SKU ও স্টক ইতিহাস অক্ষুণ্ণ থাকবে।`
                : `Archive "${archiveTarget.nameEn || archiveTarget.nameBn}"? It will be hidden from the active storefront while preserving past orders, SKUs, and stock audit history.`}
            </p>
            <div className="pt-3 border-t border-border flex justify-end gap-2">
              <button
                type="button"
                disabled={isArchiving}
                onClick={() => setArchiveTarget(null)}
                className="min-h-11 px-4 py-2 bg-surface text-ink border border-border text-xs font-medium"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isArchiving}
                onClick={() => void handleConfirmArchiveProduct()}
                className="min-h-11 px-4 py-2 bg-danger text-white font-bold text-xs disabled:opacity-50"
              >
                {isArchiving
                  ? isBn
                    ? 'আর্কাইভ হচ্ছে...'
                    : 'Archiving...'
                  : isBn
                  ? 'আর্কাইভ করুন'
                  : 'Archive Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: CATEGORY ADD / EDIT MODAL */}
      {isCategoryModalOpen && (
        <div
          style={{ top: bannerOffsetPx }}
          className="fixed inset-x-0 bottom-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${idPrefix}-cat-modal-title`}
            style={{ maxHeight: `calc(100dvh - ${bannerOffsetPx}px - 2rem)` }}
            className="w-full max-w-md overflow-y-auto bg-surface border border-border p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 id={`${idPrefix}-cat-modal-title`} className="font-bold text-ink text-sm">
                {categoryFormData.id
                  ? isBn
                    ? 'ক্যাটাগরি এডিট করুন'
                    : 'Edit Category'
                  : isBn
                  ? 'নতুন ক্যাটাগরি তৈরি করুন'
                  : 'Create New Category'}
              </h2>
              <button
                type="button"
                disabled={isSavingCategory || isUploadingCategory}
                onClick={() => setIsCategoryModalOpen(false)}
                aria-label={isBn ? 'ক্যাটাগরি মডাল বন্ধ করুন' : 'Close category modal'}
                className="min-h-11 min-w-11 flex items-center justify-center text-muted hover:text-ink"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {categoryError && (
              <div
                role="alert"
                className="p-3 text-xs font-medium border bg-danger/10 border-danger/30 text-danger"
              >
                {categoryError}
              </div>
            )}

            <form onSubmit={handleSaveCategory} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-category-image`} className="block font-semibold text-ink">{isBn ? 'হোমপেজ ক্যাটাগরির ছবির লিংক (ঐচ্ছিক)' : 'Homepage category image URL (optional)'}</label>
                <input id={`${idPrefix}-category-image`} type="text" maxLength={2048} value={categoryFormData.imageUrl} onChange={(e) => setCategoryFormData({ ...categoryFormData, imageUrl: e.target.value })} placeholder="https://…" className="w-full min-h-11 rounded-lg border border-border bg-bg px-3 text-sm text-ink" />
                <p className="text-muted leading-relaxed">{isBn ? 'প্রস্তাবিত মাপ ১২০০ × ৯০০ পিক্সেল (৪:৩)। JPG, PNG বা WebP, সর্বোচ্চ ৫ এমবি। ছবি ফ্রেম ভরতে প্রয়োজনমতো মাঝখান থেকে কাটা হবে; ঝাপসা ব্যাকগ্রাউন্ড যোগ করা হবে না। খালি রাখলে প্রথম প্রকাশিত পণ্যের ছবি দেখাবে।' : 'Recommended: 1200 × 900 pixels (4:3). JPG, PNG or WebP, up to 5 MB. Images are centre-cropped to fill the frame without a blurred background. If empty, the first published product image is used.'}</p>
                {categoryFormData.imageUrl && <img src={productImageUrl(categoryFormData.imageUrl)} onError={productImageFallback} alt={isBn ? 'ক্যাটাগরি ছবির পূর্বরূপ' : 'Category image preview'} className="w-40 aspect-[4/3] object-cover rounded-xl border border-border" />}
                <label className="inline-flex min-h-11 items-center rounded-lg border border-border bg-surface px-4 font-semibold cursor-pointer hover:border-accent">
                  {isUploadingCategory ? (isBn ? 'আপলোড হচ্ছে…' : 'Uploading…') : (isBn ? 'ছবি আপলোড করুন' : 'Upload image')}
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={isUploadingCategory || isSavingCategory} className="sr-only" onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void uploadCategoryImage(file); }} />
                </label>
                {categoryUploadNotice && <p role="status" className="text-success">{categoryUploadNotice}</p>}
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-cat-name-bn`} className="block font-semibold text-ink">
                  {isBn ? 'ক্যাটাগরি নাম (বাংলা) *' : 'Category Name (Bangla) *'}
                </label>
                <input
                  id={`${idPrefix}-cat-name-bn`}
                  type="text"
                  required
                  maxLength={120}
                  placeholder="যেমন: ঐতিহ্যবাহী পোশাক"
                  value={categoryFormData.nameBn}
                  onChange={(e) =>
                    setCategoryFormData({ ...categoryFormData, nameBn: e.target.value })
                  }
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-cat-name-en`} className="block font-semibold text-ink">
                  {isBn ? 'ক্যাটাগরি নাম (ইংরেজি) *' : 'Category Name (English) *'}
                </label>
                <input
                  id={`${idPrefix}-cat-name-en`}
                  type="text"
                  required
                  maxLength={120}
                  placeholder="e.g. Traditional Clothing"
                  value={categoryFormData.nameEn}
                  onChange={(e) =>
                    setCategoryFormData({ ...categoryFormData, nameEn: e.target.value })
                  }
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-cat-desc-bn`} className="block font-semibold text-ink">
                  {isBn ? 'বিবরণ (বাংলা) *' : 'Description (Bangla) *'}
                </label>
                <textarea
                  id={`${idPrefix}-cat-desc-bn`}
                  rows={2}
                  required
                  maxLength={1000}
                  value={categoryFormData.descriptionBn}
                  onChange={(e) =>
                    setCategoryFormData({ ...categoryFormData, descriptionBn: e.target.value })
                  }
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-cat-desc-en`} className="block font-semibold text-ink">
                  {isBn ? 'বিবরণ (ইংরেজি)' : 'Description (English)'}
                </label>
                <textarea
                  id={`${idPrefix}-cat-desc-en`}
                  rows={2}
                  maxLength={1000}
                  placeholder="Optional English storefront description"
                  value={categoryFormData.descriptionEn}
                  onChange={(e) =>
                    setCategoryFormData({ ...categoryFormData, descriptionEn: e.target.value })
                  }
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-cat-sort`} className="block font-semibold text-ink">
                    {isBn ? 'ক্রমবিন্যাস (Sort Order)' : 'Sort Order'}
                  </label>
                  <input
                    id={`${idPrefix}-cat-sort`}
                    type="number"
                    min={0}
                    max={9999}
                    value={categoryFormData.sortOrder}
                    onChange={(e) =>
                      setCategoryFormData({
                        ...categoryFormData,
                        sortOrder: Number(e.target.value),
                      })
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-cat-icon`} className="block font-semibold text-ink">
                    {isBn ? 'আইকন নাম' : 'Icon Name'}
                  </label>
                  <input
                    id={`${idPrefix}-cat-icon`}
                    type="text"
                    maxLength={40}
                    value={categoryFormData.iconName}
                    onChange={(e) =>
                      setCategoryFormData({ ...categoryFormData, iconName: e.target.value })
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
              </div>

              <label
                htmlFor={`${idPrefix}-cat-active`}
                className="flex min-h-11 items-center gap-2 cursor-pointer pt-1"
              >
                <input
                  id={`${idPrefix}-cat-active`}
                  type="checkbox"
                  checked={categoryFormData.isActive}
                  onChange={(e) =>
                    setCategoryFormData({ ...categoryFormData, isActive: e.target.checked })
                  }
                  className="w-4 h-4 rounded-none border border-border"
                />
                <span className="font-semibold text-ink">
                  {isBn
                    ? 'স্টোরফ্রন্টে এই ক্যাটাগরি দৃশ্যমান রাখুন'
                    : 'Show this category on the storefront'}
                </span>
              </label>

              <div className="pt-4 border-t border-border flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingCategory || isUploadingCategory}
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="min-h-11 px-4 py-2 bg-surface text-ink border border-border"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingCategory || isUploadingCategory}
                  aria-busy={isSavingCategory || undefined}
                  className="relative overflow-hidden min-h-11 px-4 py-2 bg-ink text-bg font-bold border border-ink disabled:opacity-50"
                >
                  <SaveProgress active={isSavingCategory} />
                  {isSavingCategory
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving...'
                    : isBn
                    ? 'সংরক্ষণ করুন'
                    : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
