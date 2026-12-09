# Order details panel design refresh — 2026-12-09

## Scope and dependencies
`artifacts/panchabindu/src/components/admin/order-details-sheet.tsx` is opened by `admin-erp-client.tsx` using the shared `ResponsiveSheet`. It contains payment/advance and courier, customer/address, order items, customer note, call/status and staff notes, with save and quick actions. The shared sheet and backend/API were not changed. New `order-details-navigation.ts` handles in-panel scrolling and keyboard focus; its test covers null, scroll/focus ordering and section wiring. Layout uses the existing theme tokens and remains responsive.

## Threat model and integrity
- High: role permissions and financial/courier mutations must not change due to a visual refresh. Existing role gates, calculations, save handlers, and backend authorizations are retained; shortcuts only scroll and focus.
- Medium: keyboard users must be able to find the section and continue working. Native buttons have visible focus styling, target sections are programmatically focusable; shortcuts do not change URL or mutate data. Real screen-reader and keyboard/browser behavior is not verified.
- Medium: responsive layout and touch targets. Quick actions, section links and footer buttons have 44px minimum height and wrap. Actual mobile/desktop rendering and contrast have not been browser-tested.

## Verification
Navigation helper and source wiring 2/2; order management 9/9; payment verification 5/5; order financials 10/10; contracts; security 17/17 files; print UI 9/9; typecheck, targeted ESLint, Vercel build and `git diff --check` passed. No browser, physical device, production data, or live mutation test was performed. Vercel build output retains pre-existing chunk-size/dynamic-import warnings.
