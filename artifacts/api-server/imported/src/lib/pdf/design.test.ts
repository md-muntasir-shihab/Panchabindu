import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PDF_DESIGN,
  PDF_LOCKED_FIELDS,
  clampFontScale,
  normalizeHexColor,
  prefersDarkTextOnAccent,
  resolvePdfDesign,
} from './design';

test('normalizeHexColor accepts #rgb and #rrggbb and rejects everything else', () => {
  assert.equal(normalizeHexColor('#0f6bff'), '#0f6bff');
  assert.equal(normalizeHexColor('#FFF'), '#ffffff');
  assert.equal(normalizeHexColor('#0f6bffff'), '#0f6bff');
  assert.equal(normalizeHexColor('0f6bff'), null);
  assert.equal(normalizeHexColor('red'), null);
  assert.equal(normalizeHexColor('#zzzzzz'), null);
  assert.equal(normalizeHexColor(42), null);
});

test('clampFontScale keeps the scale inside the supported range', () => {
  assert.equal(clampFontScale(0.5), 0.85);
  assert.equal(clampFontScale(2), 1.15);
  assert.equal(clampFontScale('1.1'), 1.1);
  assert.equal(clampFontScale(1.07), 1.05);
  assert.equal(clampFontScale('not-a-number'), 1);
});

test('resolvePdfDesign falls back to defaults for invalid stored values', () => {
  const design = resolvePdfDesign({
    layout: { accentHex: 'not-a-colour', logoPosition: 'somewhere' as never },
    typography: { fontScale: 99 },
    fields: { customerEmail: { visible: false }, unknownField: { visible: false } },
  });
  assert.equal(design.accentHex, DEFAULT_PDF_DESIGN.accentHex);
  assert.equal(design.logoPosition, DEFAULT_PDF_DESIGN.logoPosition);
  assert.equal(design.fontScale, 1.15);
  assert.equal(design.showField.customerEmail, false);
  assert.equal(Object.hasOwn(design.showField, 'unknownField'), false);
});

test('mandatory fields and sections can never be hidden by a stored config', () => {
  const design = resolvePdfDesign({
    layout: {
      showCustomerInfo: false,
      showItems: false,
      showTotals: false,
      showSticker: false,
      showNotes: false,
    },
  });
  assert.equal(design.showSection.customerInfo, true);
  assert.equal(design.showSection.items, true);
  assert.equal(design.showSection.totals, true);
  assert.equal(design.showSection.sticker, true);
  assert.equal(design.showSection.notes, false);
  assert.ok(PDF_LOCKED_FIELDS.includes('customerPhone'));
});

test('prefersDarkTextOnAccent protects legibility on a light accent', () => {
  assert.equal(prefersDarkTextOnAccent('#ffffff'), true);
  assert.equal(prefersDarkTextOnAccent('#0b1d3a'), false);
});
