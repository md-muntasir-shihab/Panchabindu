# Admin operations desk — 2026-12-13

The `/admin` landing dashboard is now a role-aware handoff to existing workspaces, not a second Orders Grid or Finance console. The original [Operations & Finance audit](operations-finance-dashboard-2026-12-13.md) is retained as historical evidence for the earlier layout and shared backend rules.

| Dashboard element | Destination |
| --- | --- |
| Prioritized order queue | Orders Grid with the matching queue, clearing stale search, stage, date and selections |
| New orders, last seven Dhaka calendar days | Orders Grid filtered to the selected day, including any order placed that day regardless of current status |
| Low or out of stock | Product Studio → All Products with stock alert filter; shares variant availability logic, preserves a zero threshold and excludes archived products |
| Pending reviews | Product Studio → Product Reviews in its existing pending workflow; count only for users authorized to moderate |
| Customer inquiries / unrecovered carts | Customer Inbox with Unread selected / CRM with pending abandoned carts selected |
| Vendor approvals / payouts | Vendors → Approvals & QC / Payout Register filtered to Requested or Approved |
| Executive net result / Money Map | Finance → P&L / Money Map; Marketing instead opens Expenses & ROAS |

The landing page has one refresh control and uses the shell's single emergency warning. Order changes, review decisions, payout actions, and detailed financial reports remain in their owning modules. No backend policy, accounting calculation, or persistence configuration was changed by this redesign. No commit, push, deploy, or migration.

## Local verification

- `npm run typecheck` and `git diff --check` passed. Targeted ESLint checked the changed frontend files.
- Dashboard and analytics tests: 29/29 (browser-local timezone simulated as Los Angeles). Dashboard HTTP: 3/3. Admin round trip: 7/7. Admin contracts: 3/3. Catalog stock and visibility: 36/36; commerce and review permission HTTP: 3/3.
- Disposable authenticated Chromium checks passed at 1440, 1024, 768, and 360px without horizontal overflow. Coverage includes Bangla/English, keyboard navigation and focus, refresh, date-to-queue transition, catalog stock and pending review shortcuts, unread inbox, cart recovery, requested payout, and Finance drilldowns. Roles: Super Admin, Marketing Manager, and Packaging Manager. At 360px the new dashboard region also passed the automated axe WCAG 2.1 AA rule scan; this is not a full accessibility audit.
- The standalone legacy Orders API command requires an already-running preview (defaults to port 3000); the attempted invocation did not reach a server. The disposable tests above are separate evidence.

## Outstanding staging work

PostgreSQL persistence and storefront review cache/privacy checks are still open in the [Product Studio audit](product-studio-commerce-2026-12-13.md). Live vendor/escrow reconciliation remains a separate handoff. The dashboard checks used disposable local fixtures only.