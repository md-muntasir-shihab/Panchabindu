/**
 * Hero banner height stability.
 *
 * The admin uploads photos in every proportion (1376x768, 1312x816, 800x1200 …). The banner used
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
  // The body is the only in-flow child; its height comes from the container ratio.
  assert.match(carousel, /className="hero-carousel-body relative w-full"/);
  assert.match(styles, /\.hero-carousel \.hero-carousel-body \{[^}]*aspect-ratio:/);
  // Both columns are absolutely positioned inside it, so neither can push it taller.
  const copy = carousel.match(/className="hero-carousel-copy[^"]*"/)?.[0] ?? '';
  const media = carousel.match(/className="hero-carousel-media[^"]*"/)?.[0] ?? '';
  assert.match(copy, /absolute/);
  assert.match(media, /absolute/);
});

test('the ratio is defined for every carousel width, not just one breakpoint', () => {
  const ratios = styles.match(/aspect-ratio: 16 \/ [\d.]+;/g) ?? [];
  assert.ok(ratios.length >= 3, `expected a phone/tablet/desktop ratio, got ${ratios.length}`);
  // The ratio keys off the carousel width (a container query), never the viewport.
  assert.match(styles, /@container hero \(max-width: 639\.98px\)/);
  assert.match(styles, /@container hero \(min-width: 1024px\)/);
});

test('no viewport min-height can reintroduce a content-driven banner height', () => {
  assert.doesNotMatch(carousel, /min-h-\[196px\]/);
  assert.doesNotMatch(carousel, /sm:min-h-\[320px\]/);
  const media = carousel.match(/className="hero-carousel-media[^"]*"/)?.[0] ?? '';
  assert.doesNotMatch(media, /min-h-\[/);
});

test('the slide photo fills the fixed frame instead of sizing it', () => {
  // Absolutely positioned: a late-decoding image paints into the frame, never resizes it.
  assert.match(carousel, /className="absolute inset-0 h-full w-full object-cover"/);
  // Attached to the <img> element itself, not to some ancestor.
  const imgStart = carousel.indexOf('<img');
  const imgBlock = carousel.slice(imgStart, carousel.indexOf('\n    />', imgStart));
  assert.match(imgBlock, /className="absolute inset-0 h-full w-full object-cover"/);
});

test('the Ken Burns frame clips its own transform', () => {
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
