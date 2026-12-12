/**
 * Hero banner height stability.
 *
 * Legacy photos have every proportion (1376x768, 1312x816, 800x1200 …). The banner used
 * to size its media column from whatever <img> happened to be mounted, so on every autoplay tick
 * the frame grew or shrank, the copy column re-wrapped, and the whole homepage below it jumped.
 *
 * These tests make the invariant explicit: the media box owns its height through a fixed ratio,
 * the photo is absolutely positioned inside it, and no viewport `min-h` may reintroduce a
 * content-driven height. They are static, so they run without a browser.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CAROUSEL = path.join(root, 'artifacts/panchabindu/src/components/storefront/hero-carousel.tsx');
const STYLES = path.join(root, 'artifacts/panchabindu/src/index.css');
const ASSETS = path.join(root, 'artifacts/panchabindu/public/assets');

const carousel = fs.readFileSync(CAROUSEL, 'utf8');
const styles = fs.readFileSync(STYLES, 'utf8');

/** Minimal JPEG SOF reader so the test can prove the seeded banners really do differ in ratio. */
function jpegSize(file) {
  const bytes = fs.readFileSync(file);
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1];
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    i += 2 + bytes.readUInt16BE(i + 2);
  }
  return null;
}

test('the row height is owned by a ratio box, not by either column', () => {
  // The body is the only in-flow child; its height comes from its fixed ratio.
  assert.match(carousel, /className="hero-carousel-body relative w-full"/);
  assert.match(styles, /\.hero-carousel \.hero-carousel-body \{[^}]*aspect-ratio:/);
  // Both columns are absolutely positioned inside it, so neither can push it taller.
  const copy = carousel.match(/className="hero-carousel-copy[^"]*"/)?.[0] ?? '';
  const media = carousel.match(/className="hero-carousel-media[^"]*"/)?.[0] ?? '';
  assert.match(copy, /absolute/);
  assert.match(media, /absolute/);
});

test('the previous responsive sizes are based on the carousel width', () => {
  for (const [query, ratio] of [
    ['min-width: 1024px', '6.6'],
    ['min-width: 640px) and (max-width: 1023.98px', '13'],
    ['max-width: 639.98px', '19'],
    ['max-width: 359.98px', '23'],
  ]) {
    const block = styles.split(`@container hero (${query})`)[1]?.split('}')[0] ?? '';
    assert.ok(block.includes(`aspect-ratio: 16 / ${ratio};`), `${query}: ${ratio}`);
  }
  const homepage = fs.readFileSync(path.join(root, 'artifacts/panchabindu/src/components/storefront/homepage-client.tsx'), 'utf8');
  assert.doesNotMatch(homepage, /hero-full-bleed/);
});

test('no viewport min-height can reintroduce a content-driven banner height', () => {
  assert.doesNotMatch(carousel, /min-h-\[196px\]/);
  assert.doesNotMatch(carousel, /sm:min-h-\[320px\]/);
  const media = carousel.match(/className="hero-carousel-media[^"]*"/)?.[0] ?? '';
  assert.doesNotMatch(media, /min-h-\[/);
});

test('the whole slide photo fits inside the fixed frame instead of sizing it', () => {
  // Absolutely positioned: a late-decoding image paints into the frame, never resizes it.
  assert.match(carousel, /className="absolute inset-0 h-full w-full object-contain"/);
  // Attached to the <img> element itself, not to some ancestor.
  const imgStart = carousel.indexOf('<img');
  const imgBlock = carousel.slice(imgStart, carousel.indexOf('\n    />', imgStart));
  assert.match(imgBlock, /className="absolute inset-0 h-full w-full object-contain"/);
});

test('the slide frame clips its content', () => {
  assert.match(carousel, /hero-slide-frame absolute inset-0 overflow-hidden/);
  assert.match(styles, /\.hero-carousel \.hero-slide-frame \{ overflow: hidden; \}/);
});

test('layout containment keeps the copy column from feeding height back into the row', () => {
  assert.match(styles, /\.hero-carousel \{[\s\S]{0,400}?contain: layout;/);
  // Paint containment would clip the card shadow, so it must not be used.
  assert.doesNotMatch(styles, /contain: layout paint/);
});

test('the seeded banner photos really do have different ratios (the bug was reachable)', () => {
  const sizes = ['authentic_handloom_hero.jpg', 'hero-handloom.jpg', 'hero-heritage.jpg']
    .map((file) => ({ file, size: jpegSize(path.join(ASSETS, file)) }))
    .filter((entry) => entry.size);
  assert.ok(sizes.length >= 2, 'seed images must exist to prove the regression is real');
  const ratios = new Set(sizes.map((entry) => (entry.size.width / entry.size.height).toFixed(2)));
  assert.ok(
    ratios.size > 1,
    `seed banners must differ in proportion, otherwise this bug is untestable (got ${[...ratios].join(', ')})`,
  );
});


test('autoplay continues on mouse hover and the navigation chrome is absent', () => {
  assert.match(carousel, /DEFAULT_ROTATE_MS = 5000/);
  assert.doesNotMatch(carousel, /onMouseEnter|setHovered|ChevronLeft|ChevronRight|formatSlideNumber/);
  assert.match(carousel, /onTouchCancel/);
  assert.match(carousel, /tabIndex=\{0\}/);
});

test('the action has a fixed separate slot and the admin validates the upload', () => {
  const admin = fs.readFileSync(path.join(root, 'artifacts/panchabindu/src/components/admin/storefront-content-panel.tsx'), 'utf8');
  const route = fs.readFileSync(path.join(root, 'artifacts/api-server/imported/app/api/admin/brand-media/route.ts'), 'utf8');
  assert.match(styles, /\.hero-carousel \.hero-cta \{ flex: none; margin-top: auto;/);
  assert.match(admin, /dimensions.width !== 1600 \|\| dimensions.height !== 900/);
  assert.match(admin, /form.set\('purpose', 'hero'\)/);
  assert.match(admin, /ব্যানারের মাপ ডিভাইসভেদে আলাদা/);
  assert.match(admin, /Images added directly by URL are not size-checked/);
  assert.match(route, /processHeroImage/);
});

test('the banner editor is one click from the dashboard and reachable by deep link', () => {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const dashboard = read('artifacts/panchabindu/src/components/admin/admin-command-dashboard.tsx');
  const client = read('artifacts/panchabindu/src/components/admin/admin-erp-client.tsx');
  const control = read('artifacts/panchabindu/src/components/admin/phase4c-panels.tsx');
  const admin = read('artifacts/panchabindu/src/components/admin/storefront-content-panel.tsx');

  // Admins could not find the upload form: it sat in System → Control Center → Store design →
  // a collapsed "Hero banners" section. A dashboard tile and a hash link now land on it.
  assert.match(dashboard, /onOpenHeroBannerEditor/);
  assert.match(dashboard, /হোমপেজ ব্যানার/);
  assert.match(client, /#hero-banners/);
  assert.match(client, /storefrontFocus/);
  assert.match(control, /initialSection=\{storefrontFocus\}/);
  // The requested section opens itself and scrolls into view instead of staying collapsed.
  assert.match(admin, /store-section-\$\{initialSection\}/);
  assert.match(admin, /open=\{openSections\[key\] \?\? false\}/);
  assert.match(admin, /scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
});
