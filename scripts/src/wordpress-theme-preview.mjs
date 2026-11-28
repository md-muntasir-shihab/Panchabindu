#!/usr/bin/env node
/**
 * Build a static preview of the WordPress theme.
 *
 * The theme itself is PHP, so nothing in this repo can render it. This script
 * writes the same markup the templates print, using the theme's own `style.css`
 * and JavaScript plus the real catalogue data — enough to review the design
 * before it goes onto a WordPress install.
 *
 *   node scripts/src/wordpress-theme-preview.mjs
 *   → artifacts/wordpress-theme/preview/index.html | shop.html | product.html
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const themeDir = join(repoRoot, 'artifacts', 'wordpress-theme', 'panchabindu');
const outDir = join(repoRoot, 'artifacts', 'wordpress-theme', 'preview');

const catalog = JSON.parse(readFileSync(join(themeDir, 'data', 'catalog.json'), 'utf8'));
const settings = JSON.parse(readFileSync(join(themeDir, 'data', 'catalog.json'), 'utf8'));

const bn = (text) => String(text ?? '');
const digits = (value) =>
  String(value).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
const money = (amount) => `৳${digits(Number(amount).toLocaleString('en-US'))}`;
const heroImage = (path) => `../panchabindu/${path}`;
const placeholder = '../panchabindu/assets/img/product-placeholder.svg';

const brand = catalog.brand;
const hero = catalog.hero ?? [];
const trust = catalog.trust ?? [];
const categories = catalog.categories ?? [];
const products = catalog.products ?? [];
const promo = catalog.promo ?? {};
const sections = catalog.sections ?? [];
const story = catalog.story ?? {};

function icon(name) {
  const icons = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    whatsapp:
      '<path d="M12 3a9 9 0 0 0-7.7 13.6L3 21l4.5-1.2A9 9 0 1 0 12 3Z"/><path d="M9 8.9c.3-.5.7-.6 1-.6.3 0 .5.1.6.5l.5 1.1c.1.2 0 .4-.1.6l-.4.4c-.1.2-.2.3 0 .6.4.6 1.1 1.3 1.8 1.6.3.1.4.1.6-.1l.4-.5c.2-.2.4-.2.6-.1l1.2.5c.3.1.4.3.4.5 0 .5-.4 1.2-.9 1.5-.5.3-1.2.3-2.1-.1-1.4-.5-2.9-2-3.4-3.4-.3-.8-.3-1.4 0-1.9Z"/>',
    home: '<path d="m4 11 8-7 8 7"/><path d="M6 10v9h12v-9"/>',
    shop: '<path d="M4 8h16l-1.2 11H5.2L4 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    phone:
      '<path d="M6 3h3l2 5-2 1.5a10 10 0 0 0 5 5L15.5 12l5 2v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4 5.2 2 2 0 0 1 6 3Z"/>',
    'arrow-left': '<path d="M15 6l-6 6 6 6"/>',
    'arrow-right': '<path d="M9 6l6 6-6 6"/>',
    truck:
      '<path d="M3 7h11v8H3z"/><path d="M14 10h4l3 3v2h-7z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
    shield: '<path d="M12 3l7 3v5c0 4.2-2.9 7.8-7 9-4.1-1.2-7-4.8-7-9V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
    coin: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10h5M9.5 14h5"/>',
  };

  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name] ?? ''}</svg>`;
}

function layout({ title, body, active }) {
  const links = [
    { label: 'হোম', href: 'index.html', key: 'home' },
    { label: 'কেনাকাটা', href: 'shop.html', key: 'shop' },
    { label: 'আমাদের পরিচিতি', href: '#about', key: 'about' },
    { label: 'যোগাযোগ', href: '#contact', key: 'contact' },
  ];

  return `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} — ${bn(brand.name_bn)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Inter:wght@400;500;600;700&family=Noto+Sans+Bengali:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" />
<link rel="stylesheet" href="../panchabindu/style.css" />
<style>:root{--pb-accent:${brand.accent || '#1B4332'}}</style>
</head>
<body class="pb-storefront">
<a class="pb-skip screen-reader-text" href="#pb-main">মূল কনটেন্টে যান</a>
<div class="pb-announce">${bn(catalog.announcement?.text_bn)}</div>
<header class="pb-header">
  <div class="pb-container">
    <div class="pb-header__row">
      <a class="pb-brand" href="index.html" aria-label="${bn(brand.name_bn)}">
        <span class="pb-brand__mark" aria-hidden="true">প</span>
        <span class="pb-brand__text">
          <span class="pb-brand__name">${bn(brand.name_bn)}</span>
          <span class="pb-brand__tagline">${bn(brand.tagline_bn)}</span>
        </span>
      </a>
      <nav class="pb-nav" aria-label="প্রধান মেনু">
        <ul>
          ${links
            .map(
              (link) =>
                `<li class="${active === link.key ? 'current-menu-item' : ''}"><a href="${link.href}">${link.label}</a></li>`
            )
            .join('\n          ')}
        </ul>
      </nav>
      <div class="pb-header__actions">
        <button type="button" class="pb-icon-btn" data-pb-search-toggle aria-expanded="false" aria-controls="pb-search">${icon('search')}<span class="screen-reader-text">সার্চ</span></button>
        <span class="pb-lang" role="group" aria-label="ভাষা">
          <a href="#" aria-current="true">বাংলা</a><a href="#" aria-current="false">EN</a>
        </span>
        <button type="button" class="pb-icon-btn pb-menu-btn" data-pb-menu-open aria-expanded="false" aria-controls="pb-drawer">${icon('menu')}<span class="screen-reader-text">মেনু খুলুন</span></button>
      </div>
    </div>
    <div class="pb-search" id="pb-search" data-open="false">
      <form role="search" method="get" action="#">
        <label class="screen-reader-text" for="pb-search-input">পণ্য খুঁজুন</label>
        <input id="pb-search-input" type="search" placeholder="পণ্য বা ক্যাটাগরি খুঁজুন…" />
        <button type="submit" class="pb-btn">${icon('search')} খুঁজুন</button>
      </form>
    </div>
  </div>
</header>

<div class="pb-drawer" id="pb-drawer" data-open="false" role="dialog" aria-modal="true" aria-label="মেনু">
  <button type="button" class="pb-drawer__scrim" data-pb-menu-close aria-label="মেনু বন্ধ করুন"></button>
  <div class="pb-drawer__panel">
    <div class="pb-drawer__head">
      <strong>${bn(brand.name_bn)}</strong>
      <button type="button" class="pb-icon-btn" data-pb-menu-close>${icon('close')}</button>
    </div>
    <ul>${links.map((link) => `<li><a href="${link.href}">${link.label}</a></li>`).join('')}</ul>
  </div>
</div>

<main id="pb-main">${body}</main>

<footer class="pb-footer">
  <div class="pb-container">
    <div class="pb-footer__grid">
      <div>
        <div class="pb-brand" style="margin-bottom:10px;">
          <span class="pb-brand__mark" aria-hidden="true">প</span>
          <span class="pb-brand__text"><span class="pb-brand__name">${bn(brand.name_bn)}</span></span>
        </div>
        <p>${bn(brand.tagline_bn)}</p>
        <p style="margin:0 0 4px;">${bn(brand.phone)}</p>
        <p style="margin:0 0 4px;">${bn(brand.email)}</p>
        <p style="margin:0;">${bn(brand.address_bn)}</p>
      </div>
      <div>
        <p class="pb-footer__title">দোকান</p>
        <ul>
          <li><a href="shop.html">সব পণ্য</a></li>
          <li><a href="#about">আমাদের পরিচিতি</a></li>
          <li><a href="#contact">যোগাযোগ</a></li>
        </ul>
      </div>
      <div>
        <p class="pb-footer__title">নীতিমালা</p>
        <ul>
          <li><a href="#">প্রাইভেসি পলিসি</a></li>
          <li><a href="#">রিটার্ন ও রিফান্ড</a></li>
          <li><a href="#">শর্তাবলী</a></li>
        </ul>
      </div>
    </div>
    <div class="pb-footer__bottom">
      <span>${bn(catalog.storefront.copyright_bn).replace('{year}', '২০২৬').replace('{brand}', bn(brand.name_bn))}</span>
      <span>৳১,৫০০+ অর্ডারে ফ্রি ডেলিভারি</span>
    </div>
  </div>
</footer>

<a class="pb-float" href="#">${icon('whatsapp')} হোয়াটসঅ্যাপ</a>

<nav class="pb-bottom-nav" aria-label="দ্রুত লিংক">
  <a href="index.html"${active === 'home' ? ' aria-current="page"' : ''}>${icon('home')} হোম</a>
  <a href="shop.html"${active === 'shop' ? ' aria-current="page"' : ''}>${icon('shop')} কেনাকাটা</a>
  <a href="#contact">${icon('phone')} যোগাযোগ</a>
  <a href="#">${icon('whatsapp')} হোয়াটসঅ্যাপ</a>
</nav>

<script>window.pbData = { rotateMs: ${Number(settings.hero_rotate_seconds ?? 3) * 1000} };</script>
<script src="../panchabindu/assets/js/site.js"></script>
<script src="../panchabindu/assets/js/hero.js"></script>
</body>
</html>`;
}

function productCard(product) {
  const percent = product.compare_price > product.price && product.price > 0
    ? Math.round(((product.compare_price - product.price) / product.compare_price) * 100)
    : 0;
  const image = product.images?.[0] ?? placeholder;

  return `<article class="pb-card">
  <a class="pb-card__media" href="product.html" tabindex="-1" aria-hidden="true">
    <div class="pb-card__flags">
      ${product.free_delivery ? '<span class="pb-badge pb-badge--accent">ফ্রি ডেলিভারি</span>' : ''}
      ${percent ? `<span class="pb-badge pb-badge--terracotta">${digits(percent)}% ছাড়</span>` : ''}
    </div>
    <img src="${image}" alt="" loading="lazy" width="640" height="640" onerror="this.src='${placeholder}'" />
  </a>
  <div class="pb-card__body">
    <h3 class="pb-card__title"><a href="product.html">${bn(product.name_bn)}</a></h3>
    <p class="pb-card__meta">★ ${digits(product.rating)} (${digits(product.review_count)}) · ${digits(product.sold)}টি বিক্রি</p>
    <p class="pb-card__prices">
      <span class="pb-card__price">${money(product.price)}</span>
      ${percent ? `<span class="pb-card__compare">${money(product.compare_price)}</span>` : ''}
    </p>
  </div>
</article>`;
}

function heroSection() {
  if (!hero.length) return '';

  return `<section class="pb-hero" id="hero" aria-label="হিরো ব্যানার" data-pb-hero>
  <div class="pb-container">
    <div class="pb-hero__card">
      <div class="pb-hero__copy">
        <div class="pb-hero__copies">
          ${hero
            .map(
              (banner, index) => `<div class="pb-hero__copy-slide" data-pb-hero-copy data-active="${index === 0}">
            ${banner.badge_bn ? `<span class="pb-badge pb-badge--accent">${bn(banner.badge_bn)}</span>` : ''}
            ${index === 0 ? `<h1 class="pb-hero__title">${bn(banner.title_bn)}</h1>` : `<h2 class="pb-hero__title">${bn(banner.title_bn)}</h2>`}
            <p class="pb-hero__subtitle">${bn(banner.subtitle_bn)}</p>
            ${banner.cta_label_bn ? `<div class="pb-hero__actions"><a class="pb-btn" href="shop.html">${bn(banner.cta_label_bn)}</a></div>` : ''}
          </div>`
            )
            .join('\n          ')}
        </div>
        <p class="pb-hero__counter" data-pb-hero-counter>০১ / ${digits(String(hero.length).padStart(2, '0'))}</p>
      </div>

      <div class="pb-hero__media">
        ${hero
          .map(
            (banner, index) => `<div class="pb-hero__slide" data-pb-hero-slide data-active="${index === 0}">
          <a href="shop.html" aria-label="${bn(banner.title_bn)}" tabindex="${index === 0 ? '0' : '-1'}">
            <img src="${heroImage(banner.image)}" alt="${index === 0 ? bn(banner.title_bn) : ''}" ${index === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} width="1376" height="768" />
          </a>
        </div>`
          )
          .join('\n        ')}

        ${hero.length > 1
          ? `<button type="button" class="pb-hero__arrow pb-hero__arrow--prev" data-pb-hero-prev aria-label="আগের ব্যানার">${icon('arrow-left')}</button>
        <button type="button" class="pb-hero__arrow pb-hero__arrow--next" data-pb-hero-next aria-label="পরের ব্যানার">${icon('arrow-right')}</button>
        <div class="pb-hero__dots" role="tablist">
          ${hero
            .map(
              (_, index) =>
                `<button type="button" role="tab" data-pb-hero-dot="${index}" data-active="${index === 0}" aria-selected="${index === 0}" aria-label="ব্যানার ${digits(index + 1)}"></button>`
            )
            .join('')}
        </div>`
          : ''}
      </div>
    </div>
  </div>
</section>`;
}

const homeBody = `
${heroSection()}

<section class="pb-section" aria-label="সেবার তথ্য">
  <div class="pb-container">
    <div class="pb-trust">
      ${trust
        .map(
          (item, index) => `<div class="pb-trust__item">
        <span class="pb-trust__icon">${icon(['truck', 'shield', 'coin'][index % 3])}</span>
        <div>
          <p class="pb-trust__title">${bn(item.title_bn)}</p>
          <p class="pb-trust__desc">${bn(item.desc_bn)}</p>
        </div>
      </div>`
        )
        .join('\n      ')}
    </div>
  </div>
</section>

<section class="pb-section">
  <div class="pb-container">
    <div class="pb-section__head">
      <h2 class="pb-section__title">জনপ্রিয় ক্যাটাগরি</h2>
      <a class="pb-section__link" href="shop.html">সব পণ্য</a>
    </div>
    <div class="pb-cats">
      ${categories
        .map(
          (category) => `<a class="pb-cat" href="shop.html">
        <span class="pb-cat__count">${digits(products.filter((p) => p.category_slug === category.slug).length)} পণ্য</span>
        <span class="pb-cat__name">${bn(category.name_bn)}</span>
      </a>`
        )
        .join('\n      ')}
    </div>
  </div>
</section>

<section class="pb-section">
  <div class="pb-container">
    <div class="pb-section__head">
      <h2 class="pb-section__title">ফিচার্ড পণ্যসমূহ</h2>
      <a class="pb-section__link" href="shop.html">সব দেখুন</a>
    </div>
    <div class="pb-grid">
      ${products.filter((p) => p.featured).map(productCard).join('\n      ')}
    </div>
  </div>
</section>

${promo.enabled
    ? `<section class="pb-section">
  <div class="pb-container">
    <div class="pb-promo">
      <div>
        <p class="pb-eyebrow" style="margin:0 0 4px;">${bn(promo.label_bn)}</p>
        <h2 class="pb-promo__title">${bn(promo.title_bn)}</h2>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="pb-promo__code">${bn(promo.code)}</span>
        <a class="pb-btn" href="shop.html">কেনাকাটা করুন</a>
      </div>
    </div>
  </div>
</section>`
    : ''}

<section class="pb-section">
  <div class="pb-container">
    <div class="pb-section__head">
      <h2 class="pb-section__title">নতুন আগমন</h2>
      <a class="pb-section__link" href="shop.html">সব দেখুন</a>
    </div>
    <div class="pb-grid">
      ${products.slice(0, 4).map(productCard).join('\n      ')}
    </div>
  </div>
</section>

<section class="pb-section" id="about">
  <div class="pb-container">
    <div class="pb-prose">
      <p class="pb-eyebrow">আমাদের পরিচিতি</p>
      <h2>${bn(story.title_bn)}</h2>
      <p>${bn(story.p1_bn)}</p>
      <p>${bn(story.p2_bn)}</p>
    </div>
  </div>
</section>
`;

const shopBody = `
<div class="pb-container">
  <div class="pb-page-head">
    <h1 class="pb-page-head__title">${bn(catalog.storefront.collection_title_bn)}</h1>
    <p class="pb-page-head__desc">${bn(catalog.storefront.collection_subtitle_bn)}</p>
  </div>

  <nav class="pb-chips" aria-label="পণ্যের ক্যাটাগরি">
    <a href="shop.html" aria-current="true">সব পণ্য</a>
    ${categories.map((category) => `<a href="shop.html">${bn(category.name_bn)}</a>`).join('\n    ')}
  </nav>

  <div class="pb-toolbar">
    <span>${digits(products.length)} টি পণ্য</span>
    <form method="get" action="shop.html">
      <label class="screen-reader-text" for="pb-sort">সাজান</label>
      <select id="pb-sort" name="sort">
        <option>নতুন আগে</option>
        <option>কম দাম আগে</option>
        <option>বেশি দাম আগে</option>
      </select>
    </form>
  </div>

  <div class="pb-grid">
    ${products.map(productCard).join('\n    ')}
  </div>
</div>
`;

function productBody(product) {
  const variants = product.variants ?? [];
  const percentSave = product.compare_price > product.price ? product.compare_price - product.price : 0;

  return `
<div class="pb-container">
  <nav class="pb-eyebrow" style="padding-block:16px 0;" aria-label="পথ">
    <a href="index.html">হোম</a><span aria-hidden="true"> / </span><a href="shop.html">কেনাকাটা</a>
  </nav>

  <div class="pb-product">
    <div class="pb-gallery" data-pb-gallery>
      <div class="pb-gallery__main">
        <img data-pb-gallery-main src="${product.images?.[0] ?? placeholder}" alt="${bn(product.name_bn)}" width="900" height="900" onerror="this.src='${placeholder}'" />
      </div>
      ${(product.images ?? []).length > 1
        ? `<div class="pb-gallery__thumbs">
        ${product.images
          .map(
            (url, index) =>
              `<button type="button" data-pb-gallery-thumb="${url}" aria-current="${index === 0}"><img src="${url}" alt="" width="64" height="64" onerror="this.src='${placeholder}'" /></button>`
          )
          .join('\n        ')}
      </div>`
        : ''}
    </div>

    <div class="pb-buybox">
      <h1 class="pb-buybox__title">${bn(product.name_bn)}</h1>
      <p class="pb-card__meta">
        <span>SKU: ${bn(product.sku)}</span>
        <span>★ ${digits(product.rating)} (${digits(product.review_count)})</span>
        <span>${digits(product.sold)}টি বিক্রি হয়েছে</span>
      </p>

      <div class="pb-buybox__prices">
        <span class="pb-buybox__price">${money(product.price)}</span>
        ${percentSave ? `<span class="pb-buybox__compare">${money(product.compare_price)}</span><span class="pb-buybox__save">${money(percentSave)} সাশ্রয়</span>` : ''}
      </div>

      ${variants.length
        ? `<div>
        <p class="pb-eyebrow" style="margin-bottom:6px;">যেটা চান বেছে নিন</p>
        <div class="pb-variants">
          ${variants
            .map(
              (variant, index) => `<button type="button" class="pb-variant" data-pb-variant data-selected="${index === 0}">
            <span>${bn(variant.title_bn)}<br /><span class="pb-variant__stock">${digits(variant.stock)}টি স্টকে আছে</span></span>
            <span class="pb-variant__price">${money(variant.price)}</span>
          </button>`
            )
            .join('\n          ')}
        </div>
      </div>`
        : ''}

      <div class="pb-hero__actions">
        <a class="pb-btn" href="#">${icon('whatsapp')} হোয়াটসঅ্যাপে অর্ডার করুন</a>
        <a class="pb-btn pb-btn--ghost" href="#">${icon('phone')} ${bn(brand.phone)}</a>
      </div>

      <p class="pb-note">${icon('truck')}<span>${product.free_delivery ? 'এই পণ্যে ডেলিভারি ফ্রি।' : '৳১,৫০০+ অর্ডারে ফ্রি ডেলিভারি'}</span></p>

      <div class="pb-prose" style="max-width:none;padding:0;">
        <p>${bn(product.description_bn)}</p>
      </div>

      <table class="pb-specs">
        <tbody>
          ${(product.specs ?? [])
            .map((spec) => `<tr><th scope="row">${bn(spec.label_bn)}</th><td>${bn(spec.value_bn)}</td></tr>`)
            .join('\n          ')}
        </tbody>
      </table>
    </div>
  </div>

  <section class="pb-section">
    <div class="pb-section__head"><h2 class="pb-section__title">এগুলোও দেখুন</h2></div>
    <div class="pb-grid">
      ${products
        .filter((item) => item.slug !== product.slug)
        .slice(0, 3)
        .map(productCard)
        .join('\n      ')}
    </div>
  </section>
</div>
`;
}

mkdirSync(outDir, { recursive: true });

writeFileSync(
  join(outDir, 'index.html'),
  layout({ title: 'হোম', body: homeBody, active: 'home' })
);

writeFileSync(
  join(outDir, 'shop.html'),
  layout({ title: 'কেনাকাটা', body: shopBody, active: 'shop' })
);

writeFileSync(
  join(outDir, 'product.html'),
  layout({ title: products[0]?.name_bn ?? 'পণ্য', body: productBody(products[0] ?? {}), active: 'shop' })
);

console.log(`✓ preview written to ${outDir} (index.html, shop.html, product.html)`);
console.log(`  sections: ${sections.map((section) => section.type).join(' → ')}`);
