import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  loadBanglaFontBytes,
  loadFirstReadableFile,
  pdfFontCandidatePaths,
  verifyPdfWasmAsset,
} from './asset-resolver';

const realFont = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../src/assets/fonts/NotoSansBengali-Regular.ttf',
);

test('the source-layout font resolves in dev/test without any override', async () => {
  const asset = await loadBanglaFontBytes();
  // Noto Sans Bengali ships as a real TTF/OTF; a few hundred KB minimum.
  assert.ok(asset.fontBytes.byteLength > 50_000, 'font payload looks truncated');
  assert.match(asset.fontSource, /NotoSansBengali-Regular\.ttf$/);
  assert.ok(fs.existsSync(asset.fontSource), 'the reported source must exist');
});

test('PB_PDF_FONT_PATH override wins and is listed first', () => {
  const previous = process.env.PB_PDF_FONT_PATH;
  try {
    process.env.PB_PDF_FONT_PATH = realFont;
    assert.equal(pdfFontCandidatePaths()[0], realFont);
    const found = pdfFontCandidatePaths().find((candidate) => fs.existsSync(candidate));
    assert.equal(found, realFont);
  } finally {
    if (previous === undefined) delete process.env.PB_PDF_FONT_PATH;
    else process.env.PB_PDF_FONT_PATH = previous;
  }
});

test('loadFirstReadableFile reports every tried candidate in the typed error', async () => {
  const missing = path.join(os.tmpdir(), `pb-pdf-missing-${process.pid}.ttf`);
  await assert.rejects(
    () => loadFirstReadableFile([missing, missing], 'PDF_FONT_ASSET_MISSING: X'),
    (error: unknown) =>
      error instanceof Error &&
      error.message.startsWith('PDF_FONT_ASSET_MISSING: X') &&
      error.message.includes(missing),
  );
});

test('verifyPdfWasmAsset finds the harfbuzz wasm in dev/test', async () => {
  const check = await verifyPdfWasmAsset();
  assert.equal(check.found, true, `wasm not found in ${check.tried.join(' | ')}`);
  assert.match(check.source ?? '', /harfbuzz\.wasm$/);
});
