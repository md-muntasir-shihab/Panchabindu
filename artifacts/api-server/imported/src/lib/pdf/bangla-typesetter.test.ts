import assert from 'node:assert/strict';
import test from 'node:test';
import { loadBanglaFont, measureLine, wrapText } from './bangla-typesetter';

test('wrapText splits long unbroken identifiers at grapheme boundaries without loss', async () => {
  const font = await loadBanglaFont();
  for (const word of ['A234567890'.repeat(18), 'ক্ষ্মিক্তি'.repeat(50), '🙂'.repeat(20)]) {
    const lines = wrapText(font, word, 9, 90);
    assert.ok(lines.length > 1);
    assert.equal(lines.join(''), word);
    assert.ok(lines.every((line) => measureLine(font, line, 9) <= 90));
    const segments = Array.from(new Intl.Segmenter('bn', { granularity: 'grapheme' }).segment(word), (s) => s.segment);
    assert.deepEqual(lines.flatMap((line) => Array.from(new Intl.Segmenter('bn', { granularity: 'grapheme' }).segment(line), (s) => s.segment)), segments);
  }
  assert.throws(() => wrapText(font, 'text', 9, 0), RangeError);
});

test('wrapText keeps ordinary word boundaries while fitting the column', async () => {
  const font = await loadBanglaFont();
  const text = 'ডেলিভারির আগে গ্রাহককে ফোন করে জানাতে হবে এবং সাবধানে প্যাক করতে হবে';
  const lines = wrapText(font, text, 9, 100);
  assert.equal(lines.join(' '), text);
  assert.ok(lines.length > 1);
  assert.ok(lines.every((line) => measureLine(font, line, 9) <= 100));
});
