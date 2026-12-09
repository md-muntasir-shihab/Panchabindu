import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PDF_DESIGN,
  PDF_LOCKED_FIELDS,
  clampFontScale,
  normalizeHexColor,
  prefersDarkTextOnAccent,
  resolvePdfDesign,
  PDF_LABEL_DEFAULTS,
  MAX_LABEL_LENGTH,
  MAX_CUSTOM_FIELDS,
  MAX_TABLE_BORDER_PT,
  MIN_ROW_PADDING_PT,
  MAX_SECTION_GAP_PT,
  MAX_VAT_BPS,
  normalizeCustomFields,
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

test('label overrides are trimmed, capped and unknown keys dropped', () => {
  const resolved = resolvePdfDesign({
    labels: {
      page2Accounting: '  কাস্টম হিসাব  ',
      page1GrandTotal: 'x'.repeat(200),
      notARealKey: 'nope',
    },
  });
  assert.equal(resolved.labels.page2Accounting, 'কাস্টম হিসাব');
  assert.equal(resolved.labels.page1GrandTotal.length, MAX_LABEL_LENGTH);
  assert.equal(resolved.labels.page2Courier, PDF_LABEL_DEFAULTS.page2Courier);
  assert.ok(!('notARealKey' in resolved.labels));
});

test('custom fields are limited, de-duplicated and must carry a label and value', () => {
  const fields = normalizeCustomFields([
    { key: 'gift', label: 'উপহার', value: 'হ্যাঁ', showOnPage2: true },
    { key: 'gift', label: 'ডুপ্লিকেট', value: 'না' },
    { key: 'bad key!', label: 'ভুল', value: 'না' },
    { key: 'blank', label: '', value: '' },
    ...Array.from({ length: 6 }, (_, i) => ({ key: `f${i}`, label: `L${i}`, value: `V${i}` })),
  ]);
  assert.equal(fields.length, MAX_CUSTOM_FIELDS);
  assert.equal(fields[0]!.label, 'উপহার');
  assert.equal(fields[0]!.showOnPage1, true);
  assert.equal(fields[0]!.showOnPage2, true);
  assert.equal(new Set(fields.map((f) => f.key)).size, fields.length);
});

test('table, spacing and financial settings clamp to supported ranges', () => {
  const resolved = resolvePdfDesign({
    table: { borderWidthPt: 99, borderHex: '#abc', rowPaddingPt: 0 },
    spacing: { sectionGapPt: 500 },
    financial: { vatOnMarginBps: 9000 },
  });
  assert.equal(resolved.table.borderWidthPt, MAX_TABLE_BORDER_PT);
  assert.equal(resolved.table.borderHex, '#aabbcc');
  assert.equal(resolved.table.rowPaddingPt, MIN_ROW_PADDING_PT);
  assert.equal(resolved.sectionGapPt, MAX_SECTION_GAP_PT);
  assert.equal(resolved.financial.vatOnMarginBps, MAX_VAT_BPS);
});
