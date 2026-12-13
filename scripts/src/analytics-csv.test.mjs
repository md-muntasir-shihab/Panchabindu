/**
 * Tests for the CSV export helpers used by the admin analytics panel.
 * Run: pnpm run test:analytics
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const { csvEscape, toCsv } = await import(
  new URL('../../artifacts/panchabindu/src/lib/analytics/csv.ts', import.meta.url).href
);

test('neutralizes every spreadsheet formula prefix', () => {
  for (const payload of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '\rx',
    ' =SUM(A1)', '\n=1+1', '\u0000@cmd', '  |command']) {
    const escaped = csvEscape(payload);
    assert.ok(escaped.startsWith('"\''), `${payload} must be prefixed with an apostrophe`);
  }
});

test('a formula payload cannot escape its quoted cell', () => {
  assert.equal(csvEscape('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
});

test('escapes embedded quotes and joins rows with newlines', () => {
  assert.equal(csvEscape('a"b'), '"a""b"');
  assert.equal(toCsv([['day', 'views'], ['2026-11-30', 12]]), '"day","views"\n"2026-11-30","12"');
});
