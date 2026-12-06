#!/usr/bin/env node
/**
 * Export the live storefront catalogue into the WordPress theme bundle.
 *
 * The theme ships with `data/catalog.json` already filled from the demo seed.
 * Once the store runs with real data, regenerate that file from the public API
 * so the WordPress site gets the same products, categories and policies:
 *
 *   node scripts/src/wordpress-catalog-export.mjs --base https://panchabindu.bd
 *   node scripts/src/wordpress-catalog-export.mjs --base http://localhost:3000 --out /tmp/catalog.json
 *
 * Then re-open Appearance → পঞ্চবিন্দু সেটিংস and press
 * “আমার সাইটের ডেটা বসান” again — the import is idempotent (keyed by slug).
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return process.env[`PANCHABINDU_${name.toUpperCase()}`] ?? fallback;
  return process.argv[index + 1] ?? fallback;
}

const base = arg('base', '').replace(/\/$/, '');
const outPath = resolve(arg('out', join(repoRoot, 'artifacts/wordpress-theme/panchabindu/data/catalog.json')));

if (!base) {
  console.error('✗ --base is required, e.g. --base https://panchabindu.bd');
  process.exit(1);
}

function taka(poisha) {
  return Math.round((Number(poisha) || 0) / 100);
}

async function main() {
  const response = await fetch(`${base}/api/storefront`, { headers: { accept: 'application/json' } });

  if (!response.ok) {
    throw new Error(`storefront API returned ${response.status}`);
  }

  const payload = await response.json();
  const data = payload?.data ?? payload;
  const settings = data?.siteSettings ?? {};
  const storefront = settings.storefront ?? {};
  const about = settings.aboutContactPage ?? {};
  const legal = settings.legalPages ?? {};
  const categories = Array.isArray(data?.categories) ? data.categories : [];
  const products = Array.isArray(data?.products) ? data.products : [];

  if (!products.length) {
    throw new Error('the API returned no products — refusing to write an empty catalogue');
  }

  const categorySlugById = new Map(categories.map((category) => [category.id, category.slug]));

  const catalog = {
    generated_from: `${base}/api/storefront`,
    brand: {
      name_bn: settings.brandNameBn ?? '',
      name_en: settings.brandNameEn ?? '',
      tagline_bn: settings.taglineBn ?? '',
      tagline_en: settings.taglineEn ?? '',
      phone: settings.supportPhone ?? '',
      email: settings.supportEmail ?? '',
      whatsapp: settings.whatsappNumber ?? '',
      address_bn: about.warehouseAddressBn ?? '',
      address_en: about.warehouseAddressEn ?? '',
      hours_bn: about.helplineHoursBn ?? '',
      hours_en: about.helplineHoursEn ?? '',
      // The storefront paints buttons with `storefront.accentColor`; the older
      // `accentColorHex` is only used for info badges, so it is the fallback.
      accent: storefront.accentColor || settings.accentColorHex || '#1B4332',
    },
    hero: (settings.heroBanners ?? []).map((banner, index) => {
      // Demo banners live in the app's public/assets folder — the theme ships the
      // same three photos. Real uploads (https URLs) stay as they are.
      const bundled = `assets/img/hero-${index + 1}.jpg`;
      const url = banner.imageUrl ?? '';
      const image = !url ? '' : url.startsWith('/assets/') && index < 3 ? bundled : url;

      return {
        image,
        title_bn: banner.titleBn ?? '',
        title_en: banner.titleEn ?? '',
        subtitle_bn: banner.subtitleBn ?? '',
        subtitle_en: banner.subtitleEn ?? '',
        badge_bn: banner.badgeBn ?? '',
        badge_en: banner.badgeEn ?? '',
        cta_label_bn: banner.ctaLabelBn ?? '',
        cta_label_en: banner.ctaLabelEn ?? '',
        cta_href: banner.ctaHref ?? '',
        image_href: banner.imageHref ?? '',
      };
    }),
    trust: (settings.trustBadges ?? []).map((badge) => ({
      title_bn: badge.labelBn ?? '',
      title_en: badge.labelEn ?? '',
      desc_bn: badge.descBn ?? '',
      desc_en: badge.descEn ?? '',
    })),
    promo: {
      enabled: Boolean(settings.promoCampaign?.enabled),
      title_bn: settings.promoCampaign?.titleBn ?? '',
      title_en: settings.promoCampaign?.titleEn ?? '',
      code: settings.promoCampaign?.code ?? '',
      label_bn: settings.promoCampaign?.discountLabelBn ?? '',
      label_en: settings.promoCampaign?.discountLabelEn ?? '',
    },
    announcement: {
      enabled: Boolean(settings.delayBanner?.enabled),
      text_bn: settings.delayBanner?.messageBn ?? '',
      text_en: settings.delayBanner?.messageEn ?? '',
    },
    story: {
      title_bn: about.storyTitleBn ?? '',
      title_en: about.storyTitleEn ?? '',
      p1_bn: about.storyParagraph1Bn ?? '',
      p1_en: about.storyParagraph1En ?? '',
      p2_bn: about.storyParagraph2Bn ?? '',
      p2_en: about.storyParagraph2En ?? '',
    },
    navigation: (storefront.navigation ?? [])
      .filter((link) => link.enabled)
      .map((link) => ({ label_bn: link.labelBn, label_en: link.labelEn, href: link.href })),
    footer_links: (storefront.footerLinks ?? [])
      .filter((link) => link.enabled)
      .map((link) => ({ label_bn: link.labelBn, label_en: link.labelEn, href: link.href })),
    sections: (settings.homepageSections ?? [])
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((section) => ({
        type: section.type,
        enabled: Boolean(section.enabled),
        order: section.order,
        title_bn: section.titleBn ?? '',
        title_en: section.titleEn ?? '',
      })),
    storefront: {
      collection_title_bn: storefront.collectionTitleBn ?? '',
      collection_title_en: storefront.collectionTitleEn ?? '',
      collection_subtitle_bn: storefront.collectionSubtitleBn ?? '',
      collection_subtitle_en: storefront.collectionSubtitleEn ?? '',
      copyright_bn: storefront.copyrightBn ?? '',
      copyright_en: storefront.copyrightEn ?? '',
      footer_note_bn: storefront.footerNoteBn ?? '',
      footer_note_en: storefront.footerNoteEn ?? '',
    },
    categories: categories.map((category) => ({
      slug: category.slug,
      name_bn: category.nameBn,
      name_en: category.nameEn,
      description_bn: category.descriptionBn ?? '',
      description_en: category.descriptionEn ?? '',
    })),
    products: products.map((product) => {
      const variants = Array.isArray(product.variants) ? product.variants : [];
      const prices = variants.map((variant) => taka(variant.salePricePoisha));
      const comparePrices = variants
        .map((variant) => taka(variant.compareAtPricePoisha))
        .filter((value) => value > 0);

      return {
        slug: product.slug,
        name_bn: product.nameBn,
        name_en: product.nameEn,
        description_bn: product.descriptionBn ?? '',
        description_en: product.descriptionEn ?? '',
        category_slug: categorySlugById.get(product.categoryId) ?? '',
        price: prices.length ? Math.min(...prices) : 0,
        compare_price: comparePrices.length ? Math.max(...comparePrices) : 0,
        sku: variants[0]?.publicSku ?? '',
        stock: variants.reduce((total, variant) => total + (variant.stockAvailable ?? 0), 0),
        featured: Boolean(product.isFeatured),
        free_delivery: Boolean(product.isFreeDelivery),
        sold: product.totalSoldCount ?? 0,
        rating: Math.round(((product.ratingAvgBp ?? 0) / 100) * 10) / 10,
        review_count: product.reviewCount ?? 0,
        images: product.images ?? [],
        specs: (product.specs ?? []).map((spec) => ({
          label_bn: spec.labelBn,
          label_en: spec.labelEn,
          value_bn: spec.valueBn,
          value_en: spec.valueEn,
        })),
        variants: variants.map((variant) => ({
          sku: variant.publicSku,
          title_bn: variant.titleBn,
          title_en: variant.titleEn,
          price: taka(variant.salePricePoisha),
          compare_price: taka(variant.compareAtPricePoisha),
          stock: variant.stockAvailable ?? 0,
          weight_grams: variant.weightGrams ?? 0,
          image: variant.imageUrl ?? '',
        })),
      };
    }),
    pages: [
      {
        slug: 'about',
        title_bn: about.titleBn ?? 'আমাদের পরিচিতি',
        title_en: about.titleEn ?? 'About us',
        blocks_bn: [about.subtitleBn, legal.about?.contentBn, about.storyParagraph1Bn, about.storyParagraph2Bn].filter(Boolean),
        blocks_en: [about.subtitleEn, legal.about?.contentEn, about.storyParagraph1En, about.storyParagraph2En].filter(Boolean),
        story_title_bn: about.storyTitleBn ?? '',
        story_title_en: about.storyTitleEn ?? '',
      },
      {
        slug: 'contact',
        title_bn: 'যোগাযোগ',
        title_en: 'Contact',
        blocks_bn: ['অর্ডার, ডেলিভারি বা পণ্য নিয়ে যেকোনো প্রশ্নে সরাসরি আমাদের সাথে কথা বলুন — হেল্পলাইন প্রতিদিন খোলা।'],
        blocks_en: ['Questions about an order, delivery or a product? Talk to us directly — the helpline is open every day.'],
        contact_page: true,
      },
      ...['privacy', 'return_policy', 'terms']
        .filter((slug) => legal[slug])
        .map((slug) => ({
          slug,
          title_bn: legal[slug].titleBn,
          title_en: legal[slug].titleEn,
          blocks_bn: [legal[slug].contentBn],
          blocks_en: [legal[slug].contentEn],
        })),
    ],
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(catalog, null, 2)}\n`);

  console.log(
    `✓ ${catalog.products.length} products, ${catalog.categories.length} categories, ` +
      `${catalog.pages.length} pages, ${catalog.hero.length} hero banners → ${outPath}`
  );
}

main().catch((error) => {
  console.error(`✗ export failed: ${error.message}`);
  process.exit(1);
});
