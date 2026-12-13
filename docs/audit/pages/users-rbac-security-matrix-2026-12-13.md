# Users & RBAC Security Matrix — 2026-12-13

Scope: `/admin` → System & Security → Users & Roles (`users_and_rbac`). Local, disposable-fixture verification only on `audit/users-rbac-security-matrix-2026-12-13`; the inherited Finance/Dashboard work remains uncommitted. No live database access, role assignment, historical rewrite, commit, push or deployment.

## Findings and changes

| Finding | Change |
| --- | --- |
| Staff provisioning, personal security, audit history and the matrix competed for space; the directory required horizontal scrolling. | Responsive access-control header, separate Staff directory / Role matrix / Audit log / My security tabs, compact staff list and search, and focused account sheets. Arrow keys, Home and End move tab selection and focus. Staff retain existing personal security access only. |
| Raw slugs, mixed-language seed labels and nonexistent roles appeared in different parts of the UI and help. | Consistent Super Admin, Marketing Manager, Supply & Packaging Manager and Vendor / Supplier labels in English and Bangla. Normalize known legacy captions at render time, preserve deliberate custom captions and role IDs. Vendor provisioning remains in Vendors → Profile. |
| Super Admin matrix switches implied limitations the API does not enforce. An ordinary save submitted all 18 module rows. | Super Admin module rows are read-only references; other rows are searchable and editable within existing server policy. Locked delete cells explain the restriction. No-op save is disabled, a role switch warns about unsaved edits, and only changed module rows are submitted. Role labels do not replace stored slugs, and a vendor display-name-only save does not reapply the masking default to existing vendor accounts. |
| Temporary passwords were exposed in an external share URL, and resets could run from a shortcut without confirmation. | Removed third-party sharing; the 30-minute credential is initially masked, explicitly revealed/copied, or dismissed. It clears when leaving the page or signing out. Reset and unlock use the targeted confirmation sheet; the server's existing enrolled-admin reauthentication and CSRF controls still apply. |
| Unlocking an account also erased its temporary-password expiry in two service paths. | Clearing the login lockout no longer touches password expiry or rotation status. An isolated regression test failed before the fix and passes after it. |
| Audit text implied independently proven database immutability and did not identify the server-side window. | Label the page read-only, with up to 100 recent workspace events. Existing audit records were not edited. |

## Verification

- Node 22.20.0, existing dependencies; Edge/Chromium against disposable loopback Express/Vite with real fixture sessions and outbound browser requests blocked.
- RBAC browser **1/1**: keyboard tabs, English role names, Bangla staff self-service, locked/read-only controls, role-name-only persistence, credential reveal/dismiss, reset cancellation, and no horizontal overflow or Axe violations across all four views at 360px. Earlier runs reached the desktop workflow and the four Axe checks but failed to open the mobile fixture sidebar; those are not counted as passes.
- Role display **2/2**, Security **17/17 files**, Finance + security/messaging HTTP **9/9** (including Marketing and Packaging team-write denials and own-account-only snapshots), isolated audit **26/26 files**, production bundle build/typecheck and targeted lint/diff checks. Vite continues to report non-blocking chunk-size and mixed-import warnings.
- Dashboard and Finance browser reruns **2/2** after the final VAT patch, including five Finance mobile Axe scans. See the [Finance report](finance-money-map-vat-promo-2026-12-13.md) for unreconciled bank/provider evidence and tax treatment.

The matrix reflects stored rules, not production route or database entitlements. The browser fixture does not enroll real authenticators; enrolled-admin verification and replay protection are covered by the isolated security tests. No production PostgreSQL/RLS or multi-browser certification was performed.