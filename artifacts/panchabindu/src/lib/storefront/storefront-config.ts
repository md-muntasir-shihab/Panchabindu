import { z } from 'zod';

export const MAX_ABOUT_ALBUM_PHOTOS = 20;
export const MAX_ABOUT_STORY_SECTIONS = 20;
export const MAX_ABOUT_VENDORS = 30;

export const safeStoreUrl = (value: string) => {
  if (!value) return true;
  if (/[\s\\]/.test(value) || [...value].some((ch) => ch.charCodeAt(0) < 0x20)) return false;
  if (value.startsWith('#')) return true;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
};
const text = z.string().trim().max(500);
const longText = z.string().trim().max(12000);
const mediumText = z.string().trim().max(2000);
const url = z.string().trim().max(2048).refine(safeStoreUrl, 'Use a relative path or HTTPS URL');
const imageUrl = url.refine(v => !v || !v.startsWith('#'), 'Use an image URL');
const link = z.object({ id: text.min(1), labelBn: text.min(1), labelEn: text.min(1), href: url.min(1), enabled: z.boolean() });
const uniqueIds = <T extends { id: string }>(items: T[]) => new Set(items.map(v => v.id)).size === items.length;

export const aboutStorySectionSchema = z.object({
  id: text.min(1),
  yearOrTagBn: text.default(''),
  yearOrTagEn: text.default(''),
  titleBn: text,
  titleEn: text,
  contentBn: longText,
  contentEn: longText,
  imageUrl: imageUrl.default(''),
  enabled: z.boolean(),
});

export const contactVendorSchema = z.object({
  id: text.min(1),
  nameBn: text,
  nameEn: text,
  titleBn: text,
  titleEn: text,
  locationBn: text.default(''),
  locationEn: text.default(''),
  specialtyBn: text.default(''),
  specialtyEn: text.default(''),
  descriptionBn: mediumText,
  descriptionEn: mediumText,
  imageUrl,
  enabled: z.boolean(),
});

export const contactAlbumItemSchema = z.object({
  id: text.min(1),
  imageUrl,
  labelBn: text,
  labelEn: text,
  enabled: z.boolean(),
});

export const aboutContactPageSchema = z.object({
  titleBn: text.min(1),
  titleEn: text.min(1),
  subtitleBn: text.min(1),
  subtitleEn: text.min(1),
  storyTitleBn: text.min(1),
  storyTitleEn: text.min(1),
  storyParagraph1Bn: longText.min(1),
  storyParagraph1En: longText.min(1),
  storyParagraph2Bn: longText.min(1),
  storyParagraph2En: longText.min(1),
  warehouseAddressBn: text.min(1),
  warehouseAddressEn: text.min(1),
  helplineHoursBn: text.min(1),
  helplineHoursEn: text.min(1),
});

export const storefrontConfigSchema = z.object({
  // D-08: quarantined by default; not a public storefront capability.
  flashCampaignsEnabled: z.boolean().optional(),
  logoUrl: imageUrl, faviconUrl: imageUrl, logoWidth: z.number().int().min(32).max(200),
  showBrandName: z.boolean(), showTagline: z.boolean(), showSupportPhone: z.boolean(), showWhatsApp: z.boolean(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).refine(hex => {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return (1.05 / (.2126 * c[0] + .7152 * c[1] + .0722 * c[2] + .05)) >= 4.5;
  }, 'Choose a darker accent for readable white button text'),
  footerTextBn: longText, footerTextEn: longText, copyrightBn: text, copyrightEn: text,
  footerNoteBn: text, footerNoteEn: text, collectionTitleBn: text, collectionTitleEn: text,
  collectionSubtitleBn: text, collectionSubtitleEn: text,
  seoTitleBn: text, seoTitleEn: text, seoDescriptionBn: text, seoDescriptionEn: text,
  socialImageUrl: imageUrl,
  metaPixelId: z.string().trim().refine(v => v === '' || /^\d{8,20}$/.test(v), 'Meta Pixel ID must be 8–20 digits').default(''),
  ga4MeasurementId: z.string().trim().transform(v => v.toUpperCase()).refine(v => v === '' || /^G-[A-Z0-9]{6,16}$/.test(v), 'GA4 Measurement ID must look like G-XXXXXXXXXX').default(''),
  // How long each homepage hero banner stays before the next one fades in.
  heroRotateSeconds: z.number().int().min(2).max(15).default(5),
  navigation: z.array(link).max(12).refine(uniqueIds, 'Link IDs must be unique'),
  footerLinks: z.array(link).max(12).refine(uniqueIds, 'Link IDs must be unique'),
  socialLinks: z.array(link.extend({ href: url })).max(8).refine(uniqueIds, 'Link IDs must be unique'),
  aboutStorySections: z.array(aboutStorySectionSchema).max(MAX_ABOUT_STORY_SECTIONS).refine(uniqueIds, 'Story IDs must be unique').default([]),
  contactVendors: z.array(contactVendorSchema).max(MAX_ABOUT_VENDORS).refine(uniqueIds, 'Vendor IDs must be unique').default([]),
  contactAlbum: z.array(contactAlbumItemSchema).max(MAX_ABOUT_ALBUM_PHOTOS).refine(uniqueIds, 'Album IDs must be unique').default([]),
  contactAlbumEnabled: z.boolean().default(true),
  contactAlbumConfigured: z.boolean().default(false),
});
export type StorefrontConfig = z.infer<typeof storefrontConfigSchema>;

export const aboutPageCmsPayloadSchema = z.object({
  aboutContactPage: aboutContactPageSchema,
  contactAlbumEnabled: z.boolean().default(true),
  contactAlbum: storefrontConfigSchema.shape.contactAlbum,
  aboutStorySections: storefrontConfigSchema.shape.aboutStorySections,
  contactVendors: storefrontConfigSchema.shape.contactVendors,
});
export type AboutPageCmsPayload = z.infer<typeof aboutPageCmsPayloadSchema>;

export function buildAboutPageDemoPreset(): AboutPageCmsPayload {
  return {
    aboutContactPage: {
      titleBn: 'আমাদের পরিচিতি',
      titleEn: 'About Panchabindu',
      subtitleBn: 'বাংলাদেশের তৃণমূল কারিগর ও সচেতন গ্রাহকদের মাঝে নির্ভরযোগ্য, কিউসি-যাচাইকৃত ঐতিহ্যবাহী পণ্যের প্ল্যাটফর্ম।',
      subtitleEn: 'A trusted, QC-verified consignment platform bridging authentic Bangladeshi artisans and discerning customers.',
      storyTitleBn: 'পঞ্চবিন্দু (PANCHABINDU) কীভাবে কাজ করে?',
      storyTitleEn: 'How PANCHABINDU Works',
      storyParagraph1Bn: 'পঞ্চবিন্দু একটি আধুনিক মাল্টি-ভেন্ডর কনসাইনমেন্ট কমার্স প্ল্যাটফর্ম। আমরা বাংলাদেশের প্রান্তিক তাঁতি, মধু সংগ্রাহক, চা চাষী ও হস্তশিল্পীদের সাথে সরাসরি কাজ করি। প্রতিটি লট আমাদের ঢাকার সেন্ট্রাল ওয়্যারহাউসে রিসিভ করে অভিজ্ঞ টিম দ্বারা ৩ ধাপে গুণগত মান (QC) যাচাইয়ের পর নিরাপদ প্যাকেজিংয়ে ডেলিভারি করা হয়।',
      storyParagraph1En: 'PANCHABINDU is a transparent consignment platform partnering directly with rural weavers, forest-honey harvesters, tea growers, and craft collectives across Bangladesh. Every lot goes through a 3-stage physical quality inspection at our Dhaka central hub before careful eco-friendly packaging and dispatch.',
      storyParagraph2Bn: 'আমাদের মূল অঙ্গীকার দুটি—গ্রাহক যেন ঘরে বসেই শতভাগ খাঁটি ও মৌলিক পণ্য পান, আর প্রান্তিক কারিগর যেন কোনো মধ্যস্বত্বভোগী ছাড়াই সঠিক ন্যায্যমূল্য ও সময়মতো পেমেন্ট পান।',
      storyParagraph2En: 'Our promise is twofold: customers receive verified authenticity right at their doorstep, and rural artisans earn fair, transparent payouts on time without middlemen.',
      warehouseAddressBn: 'প্লট ১২, রোড ৪/এ, ধানমন্ডি আ/এ, ঢাকা-১২০৯',
      warehouseAddressEn: 'Plot 12, Road 4/A, Dhanmondi R/A, Dhaka-1209',
      helplineHoursBn: 'সকাল ৯টা – রাত ১০টা (প্রতিদিন)',
      helplineHoursEn: '9 AM – 10 PM Everyday',
    },
    contactAlbumEnabled: true,
    contactAlbum: [
      {
        id: 'demo-album-loom',
        imageUrl: '/assets/about/weaving-loom.jpg',
        labelBn: 'রূপগঞ্জের তাঁতঘরে হাতে বোনা জামদানির সূক্ষ্ম কারুকাজ',
        labelEn: 'Fine handloom Jamdani weaving at our partner workshop in Rupganj',
        enabled: true,
      },
      {
        id: 'demo-album-qc',
        imageUrl: '/assets/about/qc-packaging.jpg',
        labelBn: 'ঢাকা সেন্ট্রাল ওয়্যারহাউসে কিউসি যাচাই ও পরিবেশবান্ধব প্যাকেজিং',
        labelEn: '3-stage quality inspection and kraft packaging at our Dhaka central hub',
        enabled: true,
      },
      {
        id: 'demo-album-harvest',
        imageUrl: '/assets/about/natural-harvest.jpg',
        labelBn: 'সুন্দরবনের খাঁটি মধু, হাতে তোলা গ্রিন টি ও নকশী কাঁথার সংগ্রহ',
        labelEn: 'Raw Sundarbans honey, hand-rolled green tea, and Nakshi Kantha craft',
        enabled: true,
      },
      {
        id: 'demo-album-heritage',
        imageUrl: '/assets/hero-heritage.jpg',
        labelBn: 'বাংলার লোকজ ঐতিহ্য ও কারুশিল্পের নিপুণ সংরক্ষণ',
        labelEn: 'Preserving Bengali heritage crafts with documented provenance',
        enabled: true,
      },
      {
        id: 'demo-album-handloom',
        imageUrl: '/assets/hero-handloom.jpg',
        labelBn: 'প্রাকৃতিক সুতা ও রঙের সমন্বয়ে তৈরি প্রতিটি মৌসুমের সংগ্রহ',
        labelEn: 'Seasonal handwoven collections crafted with natural yarn and dyes',
        enabled: true,
      },
    ],
    aboutStorySections: [
      {
        id: 'demo-story-origin',
        yearOrTagBn: '২০২১ — যাত্রার সূচনা',
        yearOrTagEn: '2021 — The Beginning',
        titleBn: 'পাঁচটি মূলনীতির ওপর গড়ে ওঠা একটি স্বপ্ন',
        titleEn: 'A Vision Rooted in Five Core Principles',
        contentBn: 'খাঁটি উৎস, ন্যায্যমূল্য, স্বচ্ছ কিউসি, পরিবেশবান্ধব প্যাকেজিং এবং নির্ভরযোগ্য ডেলিভারি—এই পাঁচ বিন্দুর সমন্বয়ে পঞ্চবিন্দুর যাত্রা শুরু হয়। প্রথম বছরেই নারায়ণগঞ্জ ও টাঙ্গাইলের ১২টি তাঁতি পরিবার আমাদের সাথে যুক্ত হন।',
        contentEn: 'Panchabindu began around five guiding pillars: authentic origin, fair artisan pay, transparent QC, eco-friendly packaging, and dependable nationwide delivery. Twelve weaving families from Narayanganj and Tangail joined our very first season.',
        imageUrl: '/assets/about/weaving-loom.jpg',
        enabled: true,
      },
      {
        id: 'demo-story-qc',
        yearOrTagBn: '২০২৩ — সেন্ট্রাল কিউসি হাব',
        yearOrTagEn: '2023 — Central QC Hub',
        titleBn: 'প্রতিটি পণ্যে ৩ ধাপের গুণগত মান যাচাই',
        titleEn: 'Three-Stage Quality Verification on Every Lot',
        contentBn: 'ড্রপশিপিংয়ের অনিশ্চয়তা দূর করতে আমরা ধানমন্ডিতে নিজস্ব সেন্ট্রাল ওয়্যারহাউস ও কিউসি ল্যাব চালু করি। কাপড়ের বুনন, খাদ্যপণ্যের সতেজতা ও সঠিক ওজন হাতে-কলমে পরীক্ষা করেই কেবল শিপমেন্টের ছাড়পত্র দেওয়া হয়।',
        contentEn: 'To eliminate drop-shipping inconsistency, we opened our dedicated central warehouse and inspection desk in Dhanmondi. Fabric weave density, harvest freshness, and exact weight are checked by hand before a single parcel is sealed.',
        imageUrl: '/assets/about/qc-packaging.jpg',
        enabled: true,
      },
      {
        id: 'demo-story-fair-trade',
        yearOrTagBn: '২০২৫ — ৬৪ জেলায় বিস্তৃতি',
        yearOrTagEn: '2025 — Nationwide Reach',
        titleBn: 'তৃণমূল কারিগর থেকে দেশের প্রতিটি প্রান্তে',
        titleEn: 'From Grassroots Makers to All 64 Districts',
        contentBn: 'আজ দেশের বিভিন্ন অঞ্চলের নিবন্ধিত কারিগর, সমবায় ও খাঁটি উৎপাদকরা আমাদের কনসাইনমেন্ট পোর্টালের মাধ্যমে সরাসরি নিজেদের পণ্য যুক্ত করেন, রিয়েল-টাইম বিক্রি দেখেন এবং স্বচ্ছ এসক্রো প্রক্রিয়ায় দ্রুত পেমেন্ট বুঝে পান।',
        contentEn: 'Today, verified makers and cooperatives across Bangladesh list their lots through our transparent consignment portal, track real-time sales, and receive timely escrow-backed payouts while we deliver to all 64 districts.',
        imageUrl: '/assets/about/natural-harvest.jpg',
        enabled: true,
      },
    ],
    contactVendors: [
      {
        id: 'demo-vendor-rahima',
        nameBn: 'রহিমা খাতুন তাঁতঘর',
        nameEn: 'Rahima Khatun Handloom House',
        titleBn: 'মাস্টার জামদানি ও মসলিন কারিগর',
        titleEn: 'Master Jamdani & Muslin Weaver',
        locationBn: 'রূপগঞ্জ, নারায়ণগঞ্জ',
        locationEn: 'Rupganj, Narayanganj',
        specialtyBn: 'হাতে বোনা ঢাকাই জামদানি ও সুতি শাড়ি',
        specialtyEn: 'Handwoven Dhakai Jamdani & Fine Cotton',
        descriptionBn: 'তিন প্রজন্ম ধরে পিট-লুমে ঐতিহ্যবাহী জ্যামিতিক ও ফুলের নকশার ঢাকাই জামদানি বুনে আসছেন। প্রতিটি শাড়িতে সময় লাগে ২ থেকে ৪ সপ্তাহ।',
        descriptionEn: 'Three generations of pit-loom artistry crafting geometric and floral Dhakai Jamdani sarees—each piece woven over 2 to 4 weeks.',
        imageUrl: '/assets/about/artisan-portrait.jpg',
        enabled: true,
      },
      {
        id: 'demo-vendor-sundarbans',
        nameBn: 'সুন্দরবন প্রাকৃতিক মৌয়াল সমবায়',
        nameEn: 'Sundarbans Natural Honey Collective',
        titleBn: 'খাঁটি বনজ মধু ও ঘি সংগ্রাহক দল',
        titleEn: 'Wild Forest Honey & Natural Produce Collective',
        locationBn: 'শ্যামনগর, সাতক্ষীরা',
        locationEn: 'Shyamnagar, Satkhira',
        specialtyBn: 'খলিশা ও গরান ফুলের কাঁচা মধু',
        specialtyEn: 'Raw Khalisha & Garan Blossom Honey',
        descriptionBn: 'মৌসুমি বনজ ফুল থেকে সম্পূর্ণ তাপমুক্ত ও অপরিশোধিত পদ্ধতিতে মধু সংগ্রহ করে ব্যাচ-নম্বরসহ সরাসরি আমাদের কিউসি হাবে সরবরাহ করেন।',
        descriptionEn: 'Harvesting raw, unheated wild blossom honey seasonally with full batch traceability directly to our central quality hub.',
        imageUrl: '/assets/about/natural-harvest.jpg',
        enabled: true,
      },
      {
        id: 'demo-vendor-tetulia',
        nameBn: 'তেঁতুলিয়া ক্ষুদ্র চা ও কারুপণ্য উদ্যোগ',
        nameEn: 'Tetulia Smallholder Tea & Craft Studio',
        titleBn: 'অর্গানিক গ্রিন টি ও নকশী শিল্পী গোষ্ঠী',
        titleEn: 'Organic Green Tea & Nakshi Artisan Group',
        locationBn: 'তেঁতুলিয়া, পঞ্চগড়',
        locationEn: 'Tetulia, Panchagarh',
        specialtyBn: 'হাতে তোলা অর্গানিক চা ও নকশী কাঁথা',
        specialtyEn: 'Hand-picked Organic Tea & Nakshi Kantha',
        descriptionBn: 'হিমালয় পাদদেশের বাগান থেকে কচি পাতা তুলে প্রাকৃতিক উপায়ে শুকানো চা এবং স্থানীয় নারীদের হাতে সেলাই করা নকশী কাঁথা তৈরি করেন।',
        descriptionEn: 'Small-batch hand-picked tea leaves from the Himalayan foothills paired with heirloom Nakshi Kantha stitched by local women artisans.',
        imageUrl: '/assets/about/weaving-loom.jpg',
        enabled: true,
      },
    ],
  };
}

export function getStorefrontConfig(settings: { storefront?: StorefrontConfig; taglineBn?: string; taglineEn?: string }): StorefrontConfig {
  const config = {
    flashCampaignsEnabled: false,
    logoUrl: '', faviconUrl: '', logoWidth: 44, showBrandName: true, showTagline: false,
    showSupportPhone: false, showWhatsApp: true, accentColor: '#1B4332',
    footerTextBn: settings.taglineBn ?? '', footerTextEn: settings.taglineEn ?? '',
    copyrightBn: '© {year} {brand}। সর্বস্বত্ব সংরক্ষিত।', copyrightEn: '© {year} {brand}. All rights reserved.',
    footerNoteBn: '', footerNoteEn: '', collectionTitleBn: 'নির্বাচিত পণ্যসম্ভার', collectionTitleEn: 'Considered essentials. Everyday favourites.',
    collectionSubtitleBn: 'আপনার পছন্দের পণ্য খুঁজে নিন।', collectionSubtitleEn: 'Discover something worth bringing home.',
    seoTitleBn: '', seoTitleEn: '', seoDescriptionBn: settings.taglineBn ?? '', seoDescriptionEn: settings.taglineEn ?? '', socialImageUrl: '',
    metaPixelId: '', ga4MeasurementId: '',
    heroRotateSeconds: 5,
    navigation: [
      { id: 'home', labelBn: 'হোম', labelEn: 'Home', href: '/', enabled: true },
      { id: 'shop', labelBn: 'কেনাকাটা', labelEn: 'Shop', href: '/shop', enabled: true },
      { id: 'contact', labelBn: 'আমাদের পরিচিতি', labelEn: 'Our story', href: '/contact', enabled: true },
      { id: 'order-tracking', labelBn: 'অর্ডার ট্র্যাকিং', labelEn: 'Order Tracking', href: '/order-tracking', enabled: true },
    ],
    footerLinks: [
      { id: 'shop', labelBn: 'সব পণ্য', labelEn: 'Shop all', href: '/shop', enabled: true },
      { id: 'account', labelBn: 'অ্যাকাউন্ট ও অর্ডার', labelEn: 'Account & orders', href: '/account', enabled: true },
      { id: 'order-tracking', labelBn: 'অর্ডার ট্র্যাকিং', labelEn: 'Order Tracking', href: '/order-tracking', enabled: true },
      { id: 'contact', labelBn: 'যোগাযোগ', labelEn: 'Contact', href: '/contact', enabled: true },
    ], socialLinks: [], aboutStorySections: [], contactVendors: [], contactAlbum: [], contactAlbumEnabled: true, contactAlbumConfigured: false, ...settings.storefront,
  };
  const parsed = storefrontConfigSchema.parse(config);
  const isRemovedCategoryPage = (href: string) => /^\/categories\/?(?:[?#]|$)/i.test(href);
  // Upgrade the original combined About/Contact link without discarding edited menus.
  // Once saved, the two independent links can be edited, disabled or removed normally.
  const navigation = parsed.navigation.flatMap(link => {
    const legacyStory = link.id === 'contact' && link.href === '/contact' &&
      (link.labelEn.trim().toLowerCase() === 'our story' || link.labelBn.trim() === 'আমাদের পরিচিতি');
    if (!legacyStory || parsed.navigation.some(other => other.href === '/about')) return [link];
    const about = { ...link, href: '/about' };
    if (parsed.navigation.length >= 12 || parsed.navigation.some(other => other !== link && other.href === '/contact')) return [about];
    let id = 'contact-page';
    while (parsed.navigation.some(other => other.id === id)) id += '-new';
    return [about, { id, labelBn: 'যোগাযোগ', labelEn: 'Contact', href: '/contact', enabled: link.enabled }];
  });
  return {
    ...parsed,
    navigation: navigation.filter(link => !isRemovedCategoryPage(link.href)),
    footerLinks: parsed.footerLinks.filter(link => !isRemovedCategoryPage(link.href)),
  };
}

export const storefrontContentSchema = z.object({
  brandNameBn: text.min(1).max(100), brandNameEn: text.min(1).max(100), taglineBn: text, taglineEn: text,
  supportPhone: z.string().trim().max(30).regex(/^[+\d ()-]*$/), supportEmail: z.union([z.literal(''), z.email()]),
  whatsappNumber: z.string().trim().regex(/^\d{0,15}$/),
  maintenanceMessageBn: text, maintenanceMessageEn: text,
  delayBanner: z.object({ enabled: z.boolean(), messageBn: text, messageEn: text }),
  promoCampaign: z.object({ enabled: z.boolean(), titleBn: text, titleEn: text, code: text, discountLabelBn: text, discountLabelEn: text }),
  trustBadges: z.array(z.object({ id: text.min(1), labelBn: text, labelEn: text, descBn: text, descEn: text })).max(8).refine(uniqueIds),
  heroBanners: z.array(z.object({ id: text.min(1), titleBn: text, titleEn: text, subtitleBn: text, subtitleEn: text,
    ctaLabelBn: text, ctaLabelEn: text, ctaHref: url, badgeBn: text, badgeEn: text, imageUrl,
    // Where tapping the banner photo itself should go (separate from the button).
    imageHref: url.default('') })).max(8).refine(uniqueIds),
  homepageSections: z.array(z.object({ id: text.min(1), type: z.enum(['hero', 'trust_strip', 'categories', 'featured_products', 'promo_banner', 'new_arrivals', 'best_sellers']),
    enabled: z.boolean(), order: z.number().int().min(0).max(100), titleBn: text, titleEn: text })).max(7)
    .refine(items => uniqueIds(items) && new Set(items.map(v => v.type)).size === items.length, 'Sections must be unique'),
  legalPages: z.record(z.string().regex(/^[a-z0-9_-]{1,50}$/), z.object({ titleBn: text, titleEn: text, contentBn: longText, contentEn: longText }))
    .refine(pages => Object.keys(pages).length <= 12),
  storefront: storefrontConfigSchema,
});
export type StorefrontContent = z.infer<typeof storefrontContentSchema>;
