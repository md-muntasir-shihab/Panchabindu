# Print Engine & Invoice Studio — Full Audit Report (2026-12-05)

> **Page:** `Print Engine & Invoice Studio` (`/admin` → `print_engine` tab: `Print queue`, `Template settings`, `Print history`), connected `OrderPrintPreviewSheet` (`/admin` Orders Grid drawer), `POST /api/print/:orderNo`, and `POST /api/admin/workspace` (`generate_print_slips`, `update_print_config`).  
> **Role:** Super Admin (Parts 1–3 + Template Settings + Full History) / Ops & Packaging Staff (`print_engine:create`, Parts 1–2 & 4×6 Thermal only, Part 3 redacted server-side) / Vendor (denied workspace slips; `copy: 'packaging'` only on own order lines via `/api/print/:orderNo` without customer address/phone).  
> **Branch:** `audit/print-engine-2026-12-05`  
> **Date:** 2026-12-05

## 1. Scope & Connection Map (Step A)

- **UI Surfaces:** `artifacts/panchabindu/src/components/admin/print-engine-panel.tsx` (`PrintEnginePanel`, `PrintableSlipsDocument`, `executeNativeSlipPrint`, `PrintBrandMark`, `PrintItemThumb`, `Code128BarcodeSvg`), `artifacts/panchabindu/src/components/admin/order-print-preview-sheet.tsx` (`OrderPrintPreviewSheet`), `artifacts/panchabindu/src/components/admin/orders-grid-minimal.tsx` (row quick print button + mobile card + action dropdown). `[TRACED]`
- **Backend Endpoints & Services:** `artifacts/api-server/imported/app/api/print/[orderNo]/route.ts`, `artifacts/api-server/imported/app/api/admin/workspace/route.ts` (`generate_print_slips`, `update_print_config`), `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts` (`generateOrderPrintSlips`, `updatePrintTemplateConfig`), `artifacts/api-server/imported/src/lib/security/workspace-policy.ts`. `[TRACED]`

## 2. Findings Resolved & Verified

| ID | Severity | Finding | Root Cause Fix | Verification |
| --- | --- | --- | --- | --- |
| **PRT-01** | **P2** | `POST /api/print/:orderNo`, `generate_print_slips`, and `update_print_config` accepted unexpected extra JSON keys (`.strict()` omitted), lacked control-char checks on `orderNo`/`reprintReason`, omitted explicit `Cache-Control: private, no-store` in `/api/print/:orderNo`, and trusted raw stored product `imageUrl` in slip DTO | Added Zod `.strict()` + `hasAsciiControlChars` rejection on `/api/print/:orderNo` + explicit `Cache-Control: private, no-store` response header; added `.strict()` on workspace print Zod schemas; sanitized `items[].imageUrl` in `generateOrderPrintSlips` (`phase4b-service.ts`) | `[EXECUTED]` `npm run test:print:api` (`5/5` PASS), `phase4b.test.ts` (`6/6` PASS) |
| **PRT-02** | **P2** | `OrderPrintPreviewSheet` & `PrintEnginePanel` rendered broken visible `<img src="https://picsum.photos/...">` boxes when offline/blocked (`LEDGER.md` item) and stalled `executeNativeSlipPrint` for `2000ms` per unloaded image | Added `PrintItemThumb` component with `onError` self-hiding (`loading="eager"` + `safeStoreUrl`), pruned `.print-item-thumb-box` on broken `naturalWidth === 0` in print iframe, capped iframe image wait at `750ms` | `[EXECUTED]` `test:print:browser` (`Print Slips broken images self-hide cleanly` across Chromium/Firefox/WebKit) |
| **PRT-03** | **P2** | `executeNativeSlipPrint` threw a hard browser error when `CSS.supports('zoom', '1')` was false | Replaced hard throw with graceful `transform: scale(var(--print-scale, 1)); transform-origin: top left;` fallback while preserving `zoom` where supported | `[EXECUTED]` `test:print:browser` (`executeNativeSlipPrint transform fallback invoked print() (1x)` + Firefox/WebKit live iframe `print()`) |
| **PRT-04** | **P2** | On `360–430px` mobile, interactive `<select>` elements inside wrapper divs measured `34px` (`<44px`), and on `844x390` mobile landscape & `768x1024` tablet `sm:min-h-[34..38px]` shrank 11 buttons/controls below `44px` | Applied `min-h-[44px] lg:min-h-[36px]` directly on queue `<select>` elements and shifted `sm:min-h-*` breakpoints to `lg:` across `PrintEnginePanel` and `OrderPrintPreviewSheet` | `[EXECUTED]` `test:print:browser` 9-viewport sweep (`smallTargets=0`, `smallInputs=0`, `overflow=0px` on all 9 viewports) |
| **PRT-05** | **P2** | Bilingual EN leaks inside `.print-slips` (`পোস্টকোড:`, `প্রেরক ঠিকানা:`, `অর্ডার বারকোড / Order barcode`, raw `unpaid`/`confirmed_yes`/`নিরাপদ (Low Risk)`); EN error responses preferred `errorBn` only | Added `formatPaymentStatusLabel`, `formatCallStatusLabel`, `formatFraudRiskLabel`, localized EN strings, and `!bn && data.errorEn` precedence | `[EXECUTED]` `test:print:browser` (`EN mode localization verified on printable slips`) |
| **PRT-06** | **P2** | `Template Settings` height inputs snapped `NaN` back to `95` on every keystroke (blocking backspace+retype), checklist lacked item count (`X/20`), and Print History `Reprint` button left `searchQuery`/`courierFilter` active (hiding the selected order) | Replaced eager height coercion with `heightDrafts` clamped on blur/submit; added `X/20` counter & pre-submit length check; cleared `searchQuery` & `courierFilter` on History `Reprint` | `[EXECUTED]` `test:print:browser` (Height typing + History Reprint tests PASS) |
| **PRT-07** | **P3** | Hardcoded Tailwind colors (`emerald-*`, `slate-*`, `sky-*`, `amber-*`, `red-*`), `text-success` on `bg-success/10` WCAG AA contrast dip, and missing `aria-hidden="true"` on 3 decorative print icons | Switched to high-contrast semantic tokens (`text-ink` on `bg-success/10` / `bg-danger/10`, `bg-surface`/`bg-bg`) and added `aria-hidden="true"` on `AlertTriangle`, `CheckSquare`, and `orders-grid-minimal.tsx` `<Printer>` | `[EXECUTED]` `audit:eslint:print` (`0`), `audit:eslint:orders` (`0`), `test:print:browser` (`0` Axe violations across Chromium/Firefox/WebKit & Print Preview Drawer) |

## 3. Shared Files Changed & Verification Summary

- **Shared files touched:** `artifacts/api-server/imported/app/api/admin/workspace/route.ts`, `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts`, `artifacts/panchabindu/src/components/admin/orders-grid-minimal.tsx`.
- **Commands executed after final edit (`[EXECUTED]`):**
  - `npm run audit:eslint:print` → exit `0`
  - `npm run audit:eslint:orders` → exit `0`
  - `npm run typecheck` → exit `0`
  - `npx tsx --tsconfig artifacts/api-server/tsconfig.json --test artifacts/api-server/imported/src/lib/admin/phase4b.test.ts` (temp sandbox fixture) → `6/6 PASS`
  - `npm run test:print:api` → `5/5 PASS`
  - `npm run test:print:browser` → PASS across all 9 viewports + Chromium/Firefox/WebKit + Axe WCAG 2.1 AA (`0` violations)
  - `.venv\Scripts\semgrep.exe --config p/typescript --config p/react --config p/owasp-top-ten --no-git-ignore --quiet ...` → exit `0` (`0` findings)
  - `npm run build` → exit `0`
  - `npm run audit:gitleaks` → exit `0` (`0` leaks)
