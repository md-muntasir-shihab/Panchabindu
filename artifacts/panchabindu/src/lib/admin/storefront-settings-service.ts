import {
  aboutPageCmsPayloadSchema,
  getStorefrontConfig,
  storefrontContentSchema,
} from '../storefront/storefront-config';
import { readErpState, writeErpState } from '../db/repository';
import { appendImmutableAuditLog, readAdminStore, writeAdminStore } from './phase4a-service';
import { isFirstLoginGateCleared, type ActorSecurityContext } from '../../types/permissions';

export function updateStorefrontContent(actor: ActorSecurityContext, input: unknown) {
  if (actor.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(actor)) return { success: false, errorBn: 'শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন স্টোরের কনটেন্ট বদলাতে পারবেন।' };
  const parsed = storefrontContentSchema.safeParse(input);
  if (!parsed.success) return { success: false, errorBn: 'ফর্মের তথ্য যাচাই করুন।', errorEn: 'Please check the form fields.', issues: parsed.error.issues.map(v => ({ path: v.path.join('.'), message: v.message })) };
  const state = readErpState();
  if (parsed.data.promoCampaign.enabled && !state.promoCodes.some(v => v.code.toLowerCase() === parsed.data.promoCampaign.code.toLowerCase() && v.isActive && (!v.expiresAt || Date.parse(v.expiresAt) > Date.now()))) {
    return { success: false, errorBn: 'সক্রিয় কুপনের কোড বেছে নিন অথবা অফার ব্যানার বন্ধ করুন।', errorEn: 'Select an active coupon code or disable the offer banner.' };
  }
  const existingStorefront = getStorefrontConfig(state.siteSettings);
  state.siteSettings = {
    ...state.siteSettings,
    ...parsed.data,
    delayBanner: { ...parsed.data.delayBanner, enabled: false },
    storefront: {
      ...parsed.data.storefront,
      contactAlbumConfigured:
        parsed.data.storefront.contactAlbumConfigured || existingStorefront.contactAlbumConfigured,
      showSupportPhone: false,
    },
  };
  const audit = readAdminStore();
  appendImmutableAuditLog(audit, { actorUserId: actor.userId, actorUsername: actor.username, actorRole: actor.roleSlug,
    actionCode: 'STOREFRONT_CONTENT_UPDATED', targetType: 'system', targetId: 'site_settings',
    summaryBn: 'স্টোরের ব্র্যান্ডিং, হোমপেজ এবং কনটেন্ট হালনাগাদ হয়েছে।', metadata: { fields: Object.keys(parsed.data) } });
  writeErpState(state);
  writeAdminStore(audit);
  return { success: true, siteSettings: state.siteSettings };
}

export function updateAboutPageCms(actor: ActorSecurityContext, input: unknown) {
  if (actor.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(actor)) {
    return {
      success: false,
      errorBn: 'শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন পরিচিতি পেজের কনটেন্ট হালনাগাদ করতে পারবেন।',
      errorEn: 'Only an authorized super admin can update the About page content.',
    };
  }
  const parsed = aboutPageCmsPayloadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      errorBn: 'পরিচিতি পেজের তথ্য যাচাই করুন (সর্বোচ্চ ২০টি ছবি, ২০টি অধ্যায় ও ৩০টি ভেন্ডর সমর্থিত)।',
      errorEn: 'Please verify the About page fields (max 20 photos, 20 story chapters, and 30 vendors).',
      issues: parsed.error.issues.map((v) => ({ path: v.path.join('.'), message: v.message })),
    };
  }
  const state = readErpState();
  const currentStorefront = getStorefrontConfig(state.siteSettings);
  state.siteSettings = {
    ...state.siteSettings,
    aboutContactPage: {
      ...state.siteSettings.aboutContactPage,
      ...parsed.data.aboutContactPage,
    },
    storefront: {
      ...currentStorefront,
      contactAlbumEnabled: parsed.data.contactAlbumEnabled,
      contactAlbumConfigured: true,
      contactAlbum: parsed.data.contactAlbum,
      aboutStorySections: parsed.data.aboutStorySections,
      contactVendors: parsed.data.contactVendors,
    },
  };
  const audit = readAdminStore();
  appendImmutableAuditLog(audit, {
    actorUserId: actor.userId,
    actorUsername: actor.username,
    actorRole: actor.roleSlug,
    actionCode: 'ABOUT_PAGE_CMS_UPDATED',
    targetType: 'system',
    targetId: 'about_page_cms',
    summaryBn: `আমাদের পরিচিতি পেজ হালনাগাদ হয়েছে (ছবি: ${parsed.data.contactAlbum.length}, অধ্যায়: ${parsed.data.aboutStorySections.length}, ভেন্ডর: ${parsed.data.contactVendors.length})।`,
    metadata: {
      albumCount: parsed.data.contactAlbum.length,
      contactAlbumEnabled: parsed.data.contactAlbumEnabled,
      storyCount: parsed.data.aboutStorySections.length,
      vendorCount: parsed.data.contactVendors.length,
    },
  });
  writeErpState(state);
  writeAdminStore(audit);
  return { success: true, siteSettings: state.siteSettings };
}
