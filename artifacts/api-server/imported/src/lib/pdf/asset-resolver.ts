import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolves the runtime assets the PDF engine needs (the Noto Sans Bengali font and, on
 * demand, the HarfBuzz wasm file).
 *
 * The same code runs in two very different layouts:
 *
 *  - Dev / test: `tsx` executes the source tree. `import.meta.url` points at
 *    `artifacts/api-server/imported/src/lib/pdf/`, so the font lives at
 *    `../../../../src/assets/fonts/` (that is `artifacts/api-server/src/assets/fonts/`).
 *    `harfbuzzjs` loads its own wasm from node_modules — nothing to do.
 *
 *  - Production bundle: esbuild inlines this module into `dist/app.mjs`, so
 *    `import.meta.url` points at `dist/app.mjs`. `build.mjs` therefore copies
 *    the font to `dist/assets/fonts/` and the wasm to `dist/harfbuzz.wasm`
 *    (the bundled emscripten glue resolves the wasm relative to its own module
 *    file, i.e. next to `app.mjs`), and `vercel.json` ships both via
 *    `functions.includeFiles`.
 *
 * Neither location is user input; an operator can override the font with
 * `PB_PDF_FONT_PATH` (absolute path) to debug asset tracing without a rebuild.
 */

const FONT_FILE_NAME = 'NotoSansBengali-Regular.ttf';
const WASM_FILE_NAME = 'harfbuzz.wasm';

export interface PdfFontAsset {
  readonly fontBytes: Uint8Array;
  /** Which candidate path won; surfaced in diagnostics, never logged with other PII. */
  readonly fontSource: string;
}

export function pdfFontCandidatePaths(): string[] {
  const candidates: string[] = [];
  const override = process.env.PB_PDF_FONT_PATH?.trim();
  if (override) candidates.push(override);
  try {
    candidates.push(
      fileURLToPath(
        new URL(`../../../../src/assets/fonts/${FONT_FILE_NAME}`, import.meta.url),
      ),
    );
  } catch {
    // import.meta.url is unavailable in some worker contexts; the remaining candidates apply.
  }
  // The esbuild banner defines globalThis.__dirname for the CJS interop shim; in the
  // production bundle it is the dist/ directory holding app.mjs.
  const bundledDir = (globalThis as { __dirname?: string }).__dirname;
  if (bundledDir) {
    candidates.push(path.join(bundledDir, 'assets', 'fonts', FONT_FILE_NAME));
  }
  return candidates;
}

export function pdfWasmCandidatePaths(): string[] {
  const candidates: string[] = [];
  const override = process.env.PB_PDF_WASM_PATH?.trim();
  if (override) candidates.push(override);
  const bundledDir = (globalThis as { __dirname?: string }).__dirname;
  if (bundledDir) {
    candidates.push(path.join(bundledDir, WASM_FILE_NAME));
  }
  try {
    // Resolves from this module to node_modules in dev/test; throws inside the
    // production bundle (harfbuzzjs is inlined, no node_modules), which is fine.
    const require = createRequire(import.meta.url);
    candidates.push(require.resolve(`harfbuzzjs/dist/${WASM_FILE_NAME}`));
  } catch {
    // Bundled layout: the node_modules candidate does not exist.
  }
  return candidates;
}

export async function loadFirstReadableFile(
  candidates: string[],
  label: string,
): Promise<{ bytes: Uint8Array; source: string }> {
  const tried: string[] = [];
  for (const candidate of candidates) {
    tried.push(candidate);
    try {
      const bytes = await readFile(candidate);
      if (bytes.byteLength === 0) throw new Error('file is empty');
      return { bytes, source: candidate };
    } catch {
      continue;
    }
  }
  throw new Error(
    `${label} was not found in any known location: ${tried.join(' | ')}`,
  );
}

let fontPromise: Promise<PdfFontAsset> | null = null;

export function loadBanglaFontBytes(): Promise<PdfFontAsset> {
  if (!fontPromise) {
    fontPromise = loadFirstReadableFile(pdfFontCandidatePaths(), 'PDF_FONT_ASSET_MISSING: NotoSansBengali-Regular.ttf').then(
      ({ bytes, source }) => ({ fontBytes: bytes, fontSource: source }),
    ).catch((error) => {
      fontPromise = null;
      throw error;
    });
  }
  return fontPromise;
}

/**
 * Best-effort pre-flight for the wasm file. HarfBuzz initialises at import time in the
 * bundle, so by the time this runs the wasm has already been located — this check exists
 * to give operator tooling a readable list of the candidates when tracing goes wrong.
 */
export async function verifyPdfWasmAsset(): Promise<{ found: boolean; source: string | null; tried: string[] }> {
  for (const candidate of pdfWasmCandidatePaths()) {
    try {
      const bytes = await readFile(candidate);
      if (bytes.byteLength > 0) return { found: true, source: candidate, tried: [] };
    } catch {
      continue;
    }
  }
  const tried = pdfWasmCandidatePaths();
  return { found: false, source: null, tried };
}
