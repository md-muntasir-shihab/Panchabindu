import type { SystemRoleSlug } from '@/types/permissions';

type Locale = 'bn' | 'en';
type RoleName = { nameBn?: string; nameEn?: string };

const DEFAULT_ROLE_NAMES = {
  super_admin: { bn: 'সুপার অ্যাডমিন', en: 'Super Admin' },
  admin: { bn: 'অ্যাডমিন', en: 'Admin' },
  customer_support: { bn: 'কাস্টমার সাপোর্ট', en: 'Customer Support' },
  order_manager: { bn: 'অর্ডার ম্যানেজার', en: 'Order Manager' },
  finance_manager: { bn: 'ফাইন্যান্স ম্যানেজার', en: 'Finance Manager' },
  vendor: { bn: 'সাপ্লায়ার / ভেন্ডর', en: 'Vendor / Supplier' },
  marketing_manager: { bn: 'মার্কেটিং ম্যানেজার', en: 'Marketing Manager' },
  packaging_manager: { bn: 'সাপ্লাই ও প্যাকেজিং ম্যানেজার', en: 'Supply & Packaging Manager' },
} satisfies Record<SystemRoleSlug, Record<Locale, string>>;

const LEGACY_BANGLA_NAMES: Record<SystemRoleSlug, string[]> = {
  super_admin: ['সুপার অ্যাডমিন (Super Admin)'],
  admin: ['অ্যাডমিন (Admin)'],
  customer_support: ['কাস্টমার সাপোর্ট (Customer Support)'],
  order_manager: ['অর্ডার ম্যানেজার (Order Manager)'],
  finance_manager: ['ফাইন্যান্স ম্যানেজার (Finance Manager)'],
  vendor: ['সাপ্লায়ার / ভেন্ডর (Vendor)', 'সাপ্লায়ার / ভেন্ডর'],
  marketing_manager: ['মার্কেটিং ম্যানেজার (Marketing)'],
  packaging_manager: ['সাপ্লাই ও প্যাকেজিং ম্যানেজার (Packaging)'],
};

/** Display-only: keep custom names and never change the persisted role slug. */
export function roleDisplayName(slug: string | undefined, locale: Locale, role?: RoleName): string {
  const name = (locale === 'bn' ? role?.nameBn : role?.nameEn)?.trim();
  const key = slug as SystemRoleSlug;
  const fallback = slug && Object.hasOwn(DEFAULT_ROLE_NAMES, slug) ? DEFAULT_ROLE_NAMES[key][locale] : undefined;
  if (name && !(fallback && locale === 'bn' && LEGACY_BANGLA_NAMES[key].includes(name))) return name;
  return fallback ?? (locale === 'bn' ? 'অজানা রোল' : 'Unknown role');
}