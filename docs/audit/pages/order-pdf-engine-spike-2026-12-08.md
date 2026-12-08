# P0 spike — server-side Bangla PDF engine (result: GO)

> 2026-12-08 · Branch `audit/messaging-hub-2026-12-08`

## Question

Can the server produce real A4 PDF files with correct Bangla shaping, scannable codes and a
50-order ZIP without Chromium — inside the Node/serverless budget?

## What was built

- `artifacts/api-server/imported/src/lib/pdf/bangla-typesetter.ts` — HarfBuzz shaping +
  pdf-lib vector glyph drawing (no font embedding, so no subsetting/shaping loss).
- `artifacts/api-server/src/assets/fonts/NotoSansBengali-Regular.ttf` (200 KB, OFL).
- `artifacts/api-server/scripts/pdf-engine-spike.ts` — builds an A4 invoice with header, Bangla
  body copy, addresses, currency, Code128 barcode, tracking QR, dashed cut line; renders a shaping
  preview PNG; builds 50 separate PDFs into one ZIP.
- Dependencies (api-server): `pdf-lib`, `harfbuzzjs`, `jszip`, `bwip-js`, `fontkit`;
  dev: `jsqr` (decode check).

## Measured output (`pnpm --filter @workspace/api-server exec tsx scripts/pdf-engine-spike.ts`)

| Metric | Value |
| --- | --- |
| Single PDF | ~200–310 ms, 34.6 KB |
| 50 separate PDFs + ZIP (DEFLATE) | ~4.5–4.8 s, 1.46 MB |
| Peak RSS during 50-batch | 262–271 MB |
| A4 check (reopened with pdf-lib) | 595.28 × 841.89, 1 page |
| QR round-trip (bwip-js → jsQR decode) | payload matches |
| Shaping preview | `ক্ষ ঞ্জ স্ত্র জ্ঞ` conjuncts + reph render correctly (`preview.png`) |

## Consequences for the build

- Vector glyphs mean **text is not selectable/extractable** in the PDF. Print and scan quality are
  unaffected; a text layer would need a shaping-aware PDF writer (out of scope) — documented rather
  than pretended.
- HarfBuzz loads `harfbuzz.wasm` relative to the package file. On Vercel the wasm must be traced
  into the function bundle (verify with `vercel build` / `outputFileTracingIncludes`); if tracing
  fails, embed the wasm bytes via a small loader. This is the one deployment risk left from the spike.
- 50 orders ≈ 270 MB RSS, so bulk stays synchronous only at ≤50 orders per request; larger batches
  must be chunked. 4.8 s is inside the default function timeout but chunking is safer.
- Image embedding (`embedPng`) is not yet exercised for product thumbnails; do that in P2 with the
  existing `safeStoreUrl` guard and a size cap.

## Not verified

- No Vercel deploy/build in this turn — wasm tracing is `[ASSUMED]` until a build runs.
- PDF page was not rasterised (no `pdftoppm`/ImageMagick PDF delegate on this machine); layout was
  verified by structure (page size, content stream, image count) and the shaping PNG.
