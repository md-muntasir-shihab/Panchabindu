/**
 * Storefront visibility helpers for the product studio.
 *
 * A product only reaches `/api/storefront` when its status is `active`. Every new
 * product starts as `draft`, which is why freshly added products "could not be
 * found" — the studio now says this out loud on every row and offers one click to
 * publish. Kept pure so the wording and the gate are unit-tested.
 */

export type ProductStatusLike = 'draft' | 'active' | 'archived';

export interface StorefrontVisibilityChip {
  /** Stable key for `data-testid`/styling hooks. */
  key: 'visible' | 'draft' | 'archived';
  labelBn: string;
  labelEn: string;
  /** True only when the product is listed on the public storefront. */
  visibleOnStorefront: boolean;
  /** True when a single click can publish it. */
  canPublish: boolean;
}

export function isVisibleOnStorefront(status: ProductStatusLike | string): boolean {
  return status === 'active';
}

export function describeStorefrontVisibility(
  status: ProductStatusLike | string
): StorefrontVisibilityChip {
  if (status === 'active') {
    return {
      key: 'visible',
      labelBn: 'ওয়েবসাইটে দৃশ্যমান',
      labelEn: 'Visible on website',
      visibleOnStorefront: true,
      canPublish: false,
    };
  }
  if (status === 'archived') {
    return {
      key: 'archived',
      labelBn: 'ওয়েবসাইটে নেই (আর্কাইভড)',
      labelEn: 'Hidden (archived)',
      visibleOnStorefront: false,
      canPublish: false,
    };
  }
  return {
    key: 'draft',
    labelBn: 'ড্রাফট — ওয়েবসাইটে দেখা যাচ্ছে না',
    labelEn: 'Draft — not on the website',
    visibleOnStorefront: false,
    canPublish: true,
  };
}

/** Post-save notice: a saved draft can never show up on the storefront. */
export function buildSaveFeedback(
  status: ProductStatusLike | string,
  locale: 'bn' | 'en'
): { kind: 'published' | 'draft' | 'archived'; text: string; isWarning: boolean } {
  if (status === 'active') {
    return {
      kind: 'published',
      text:
        locale === 'bn'
          ? 'পণ্য সেভ হয়েছে এবং ওয়েবসাইটে দৃশ্যমান (সক্রিয়)।'
          : 'Product saved and live on the website (active).',
      isWarning: false,
    };
  }
  if (status === 'archived') {
    return {
      kind: 'archived',
      text:
        locale === 'bn'
          ? 'পণ্য আর্কাইভড হিসেবে সেভ হয়েছে — স্টোরফ্রন্টে দেখা যাবে না।'
          : 'Product saved as archived — it will not appear on the storefront.',
      isWarning: true,
    };
  }
  return {
    kind: 'draft',
    text:
      locale === 'bn'
        ? 'ড্রাফট হিসেবে সেভ হয়েছে — ওয়েবসাইটে দেখাতে ‘সক্রিয়’ করুন।'
        : 'Saved as a draft — set it to Active to show it on the website.',
    isWarning: true,
  };
}
