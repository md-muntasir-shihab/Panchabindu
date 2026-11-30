import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSaveFeedback,
  describeStorefrontVisibility,
  isVisibleOnStorefront,
} from './product-visibility';

/**
 * The "নতুন পণ্য দেখা যাচ্ছে না" bug had one root cause: a product only reaches the
 * storefront when its status is `active`, and every new product starts as `draft`.
 * These checks pin the three promises that fix it in the UI.
 */

test('only active products count as storefront-visible', () => {
  assert.equal(isVisibleOnStorefront('active'), true);
  assert.equal(isVisibleOnStorefront('draft'), false);
  assert.equal(isVisibleOnStorefront('archived'), false);
  assert.equal(isVisibleOnStorefront(''), false);
});

test('draft rows explain invisibility and offer a one-click publish', () => {
  const chip = describeStorefrontVisibility('draft');
  assert.equal(chip.key, 'draft');
  assert.equal(chip.visibleOnStorefront, false);
  assert.equal(chip.canPublish, true);
  assert.match(chip.labelBn, /ড্রাফট/);
  assert.match(chip.labelBn, /ওয়েবসাইটে দেখা যাচ্ছে না/);
  assert.match(chip.labelEn, /Draft/);
  assert.match(chip.labelEn, /not on the website/);
});

test('active rows are marked visible and cannot be published twice', () => {
  const chip = describeStorefrontVisibility('active');
  assert.equal(chip.key, 'visible');
  assert.equal(chip.visibleOnStorefront, true);
  assert.equal(chip.canPublish, false);
  assert.match(chip.labelBn, /ওয়েবসাইটে দৃশ্যমান/);
});

test('archived rows are hidden and not publishable from the row', () => {
  const chip = describeStorefrontVisibility('archived');
  assert.equal(chip.key, 'archived');
  assert.equal(chip.visibleOnStorefront, false);
  assert.equal(chip.canPublish, false);
  assert.match(chip.labelBn, /আর্কাইভড/);
});

test('saving as draft warns in Bangla with the exact next step', () => {
  const feedback = buildSaveFeedback('draft', 'bn');
  assert.equal(feedback.kind, 'draft');
  assert.equal(feedback.isWarning, true);
  assert.equal(feedback.text, 'ড্রাফট হিসেবে সেভ হয়েছে — ওয়েবসাইটে দেখাতে ‘সক্রিয়’ করুন।');
});

test('saving as active is a plain success, archived is a warning', () => {
  const active = buildSaveFeedback('active', 'bn');
  assert.equal(active.kind, 'published');
  assert.equal(active.isWarning, false);
  assert.match(active.text, /দৃশ্যমান/);

  const archived = buildSaveFeedback('archived', 'en');
  assert.equal(archived.kind, 'archived');
  assert.equal(archived.isWarning, true);
  assert.match(archived.text, /will not appear/);
});
