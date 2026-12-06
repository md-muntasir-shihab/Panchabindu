#!/usr/bin/env node
/**
 * Static audit for artifacts/wordpress-theme/panchabindu.
 *
 * The theme is PHP, so `tsc` cannot see it. This script keeps the things that
 * actually break a WordPress install in check:
 *   1. required templates and includes exist,
 *   2. every `pb_*` function called somewhere is defined somewhere,
 *   3. every `get_template_part()` target exists,
 *   4. the bundled catalogue is valid JSON with the keys the seeder reads,
 *   5. every class and `data-pb-*` hook used in a template is styled/handled.
 *
 * Usage: node scripts/src/wordpress-theme-audit.mjs
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const theme = join(root, 'artifacts', 'wordpress-theme', 'panchabindu');

const problems = [];
const notes = [];

function fail(message) {
  problems.push(message);
}

function note(message) {
  notes.push(message);
}

function exists(path) {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

function walk(dir, extension, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(path, extension, found);
    } else if (entry.name.endsWith(extension)) {
      found.push(path);
    }
  }
  return found;
}

if (!exists(theme)) {
  console.error(`✗ theme folder missing: ${relative(root, theme)}`);
  process.exit(1);
}

/* 1. Files a WordPress site needs before anything renders. */
const required = [
  'style.css',
  'functions.php',
  'index.php',
  'header.php',
  'footer.php',
  'front-page.php',
  'page.php',
  'search.php',
  'searchform.php',
  '404.php',
  'archive-pb_product.php',
  'single-pb_product.php',
  'taxonomy-pb_product_cat.php',
  'inc/setup.php',
  'inc/catalog.php',
  'inc/settings.php',
  'inc/template-tags.php',
  'inc/seeder.php',
  'inc/product-metabox.php',
  'parts/hero.php',
  'parts/trust.php',
  'parts/categories.php',
  'parts/products.php',
  'parts/promo.php',
  'assets/js/site.js',
  'assets/js/hero.js',
  'assets/js/admin.js',
  'assets/img/product-placeholder.svg',
  'data/catalog.json',
];

for (const file of required) {
  if (!exists(join(theme, file))) {
    fail(`missing file: ${file}`);
  }
}

/* 2. The style.css header is what makes WordPress accept the theme. */
const style = readFileSync(join(theme, 'style.css'), 'utf8');
for (const field of ['Theme Name:', 'Version:', 'Requires PHP:', 'License:']) {
  if (!style.includes(field)) {
    fail(`style.css header is missing "${field}"`);
  }
}

/* 3. Files loaded from functions.php must exist. */
const functions = readFileSync(join(theme, 'functions.php'), 'utf8');
for (const match of functions.matchAll(/require_once\s+PB_THEME_DIR\s*\.\s*'([^']+)'/g)) {
  if (!exists(join(theme, match[1]))) {
    fail(`functions.php requires a missing file: ${match[1]}`);
  }
}

const phpFiles = walk(theme, '.php');
const phpSource = phpFiles.map((file) => readFileSync(file, 'utf8')).join('\n');

/* 4. Every pb_* helper that is called must be defined somewhere. */
const defined = new Set([...phpSource.matchAll(/function\s+(pb_[a-z0-9_]+)\s*\(/g)].map((m) => m[1]));
const called = new Set([...phpSource.matchAll(/(?<![\w$])(pb_[a-z0-9_]+)\s*\(/g)].map((m) => m[1]));

for (const name of called) {
  if (!defined.has(name)) {
    fail(`undefined helper: ${name}()`);
  }
}

/* 5. get_template_part() targets. */
for (const match of phpSource.matchAll(/get_template_part\(\s*'([^']+)'/g)) {
  if (!exists(join(theme, `${match[1]}.php`))) {
    fail(`get_template_part target missing: ${match[1]}.php`);
  }
}

/* 6. The catalogue the seeder reads. */
let catalog = null;
try {
  catalog = JSON.parse(readFileSync(join(theme, 'data/catalog.json'), 'utf8'));
} catch (error) {
  fail(`data/catalog.json is not valid JSON: ${error.message}`);
}

if (catalog) {
  for (const key of ['brand', 'hero', 'trust', 'sections', 'categories', 'products', 'pages']) {
    if (!(key in catalog)) {
      fail(`data/catalog.json is missing "${key}"`);
    }
  }

  if (Array.isArray(catalog?.categories)) {
    for (const category of catalog.categories) {
      for (const key of ['slug', 'name_bn', 'name_en']) {
        if (!category?.[key]) fail(`category "${category?.slug ?? '?'}" is missing ${key}`);
      }
    }
  }

  if (Array.isArray(catalog?.products)) {
    for (const product of catalog.products) {
      for (const key of ['slug', 'name_bn', 'price']) {
        if (product?.[key] === undefined || product?.[key] === '') {
          fail(`product "${product?.slug ?? '?'}" is missing ${key}`);
        }
      }
      if (typeof product?.price !== 'number' || product.price < 0) {
        fail(`product "${product?.slug ?? '?'}" has an invalid price`);
      }
    }
  }

  if (Array.isArray(catalog?.hero)) {
    catalog.hero.forEach((banner, index) => {
      if (!banner?.title_bn) fail(`hero banner #${index + 1} has no Bangla title`);
      if (banner?.image && !exists(join(theme, banner.image))) {
        fail(`hero banner #${index + 1} points at a missing image: ${banner.image}`);
      }
    });
  }
}

/* 7. Theme files the runtime loads must exist (enqueue paths). */
for (const match of phpSource.matchAll(/PB_THEME_URI\s*\.\s*'([^']+)'/g)) {
  const path = match[1];
  if (path.includes('.php')) continue;
  if (!exists(join(theme, path))) {
    fail(`enqueued asset missing: ${path}`);
  }
}

/* 8. CSS classes used in markup should be styled (pb- prefix only). */
const styleClasses = new Set([...style.matchAll(/\.(pb-[a-z0-9_-]+)/g)].map((m) => m[1]));
const unstyled = new Map();
// `pb-lang-en` is a body-class switch for JS, `pb-storefront` is a hook for
// site-specific CSS, and the metabox ships its own inline <style> (it renders
// on a screen where style.css is not loaded).
const ignoreClasses = new Set(['pb-lang-en', 'pb-storefront', 'pb-fields']);

for (const file of phpFiles) {
  const source = readFileSync(file, 'utf8');
  for (const attr of source.matchAll(/class="([^"]*)"/g)) {
    for (const token of attr[1].split(/\s+/)) {
      if (!token.startsWith('pb-') || token.includes('$') || token.includes("'")) continue;
      if (ignoreClasses.has(token) || styleClasses.has(token)) continue;
      unstyled.set(token, relative(theme, file));
    }
  }
}

for (const [token, file] of unstyled) {
  fail(`class .${token} is used in ${file} but never styled in style.css`);
}

/* 9. data-pb-* hooks used by JS must exist in a template (and vice versa). */
const jsSource = walk(join(theme, 'assets', 'js'), '.js')
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n');

const jsHooks = new Set([...jsSource.matchAll(/data-pb-([a-z-]+)/g)].map((m) => `data-pb-${m[1]}`));
const templateHooks = new Set([...phpSource.matchAll(/data-pb-([a-z-]+)/g)].map((m) => `data-pb-${m[1]}`));

for (const hook of jsHooks) {
  if (!templateHooks.has(hook)) {
    fail(`JS looks for [${hook}] but no template renders it`);
  }
}

for (const hook of templateHooks) {
  if (!jsHooks.has(hook) && !['data-pb-row', 'data-pb-repeat', 'data-pb-add', 'data-pb-remove', 'data-pb-media'].includes(hook)) {
    note(`template renders [${hook}] with no JS handler (fine if it is CSS-only)`);
  }
}

/* 10. Report. */
const phpCount = phpFiles.length;
const jsCount = walk(join(theme, 'assets', 'js'), '.js').length;
const productCount = Array.isArray(catalog?.products) ? catalog.products.length : 0;
const categoryCount = Array.isArray(catalog?.categories) ? catalog.categories.length : 0;

for (const message of notes) console.log(`· ${message}`);

if (problems.length) {
  console.log('');
  for (const message of problems) console.log(`✗ ${message}`);
  console.log(`\n${problems.length} problem(s) in the WordPress theme`);
  process.exit(1);
}

console.log(
  `✓ WordPress theme OK — ${phpCount} PHP files, ${jsCount} scripts, ` +
    `${productCount} products, ${categoryCount} categories, ${defined.size} helpers`
);
