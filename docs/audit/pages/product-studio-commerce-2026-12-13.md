# Product Studio: sales units, pricing and review moderation — 2026-12-13

Local implementation on `audit/vendors-fixed-fee-escrow-2026-12-13`. Earlier working-tree changes and the pending Vendors production reconciliation are separate. No production data, commit, push, deployment, or financial movement.

## Behavior and data contract

- The admin opens on **Product Overview**. Catalog intake, publication, stock and pending-review summaries live there. **All Products** keeps the searchable catalog, CSV intake and product actions. **Category Management** shows the storefront order, visibility and linked/live counts, with a shortcut to the filtered catalog. The last tab, **Catalog Health**, checks only the visible catalog snapshot and does not claim to test order, payment or courier connections.
- All 20 selling units use one allow-list; a product may set a 32-character customer-facing label. Variants share the selling unit but have independent SKU, prices, stock and packed weight. Existing catalog records without a unit are not guessed or backfilled. A change of label or unit never converts historical quantities. Inventory and checkout remain integer counts of sellable units; sell half a kilogram as a defined pack/variant rather than entering a fractional quantity.
- Effective retail price is stored in `salePricePoisha`; a genuine regular price above an offer is stored in `compareAtPricePoisha`. The server still requires that the effective price covers cost plus supplier profit. The difference is the platform margin before charges. Supplier payable, existing stock adjustment rules and historical financial snapshots are not rewritten. `weightGrams` still drives delivery estimates and remains constrained to the existing 100–100,000 g envelope.
- **Product Reviews** combines the queue, review decisions, product drill-down and recorded purchase evidence. New reviews can store an admin-only delivered-order reference and purchased public SKU. Earlier reviews without those fields show the gap rather than inventing an order or assigning an arbitrary variant. The same approval state governs public comments, count and average; the customer's submission shows a pending confirmation rather than injecting the comment into the public list.
- The staff review payload uses the existing mutation permission without exposing Phase 6 CRM or Finance data. The accompanying RBAC snapshot update records the previously added super-admin-only escrow operation; it does not change its policy.

## Local verification

- `npm run typecheck`, focused ESLint and `git diff --check`.
- Catalog API + import-weight: 9 tests; commerce API: 3 tests; catalog visibility/stock: 35 tests; contracts: 11 tests; isolated security: 17/17 files.
- Commerce fixtures exercise multiple unit groups, older clients omitting the new fields, preserved shipping weight, public price and attribute projections, approved/rejected public review state, review aggregate consistency and staff role boundaries. Two units at ৳550 total ৳1,100 and two 325 g packs produce a 650 g shipping quote.
- Browser audit uses a disposable server, real fixture authentication, intercepted external assets, and Chromium. At 360 px, it exercises keyboard tab navigation, product creation and review confirmation. It also checks nine viewport sizes and the main tab/dialog states with axe.

## Rollout checks

Verify PostgreSQL runtime document persistence and storefront caches on staging. Review the legacy catalog entries flagged as missing a sales unit; confirm the intended unit with the merchant before updating them. Review existing reviews without recorded moderation evidence before making them public. The legacy CSV template retains its existing weight-based columns; assign a selling unit in Product Studio after import. No real provider or financial reconciliation was performed.