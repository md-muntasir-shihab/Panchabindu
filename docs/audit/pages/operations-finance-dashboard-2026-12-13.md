# Operations & Finance Dashboard audit — 2026-12-13

- Branch: `audit/operations-finance-dashboard-2026-12-13`, based on `6493be710fa527c92713633bc8f8301571f8c20a`. The two pre-existing test changes were left intact.
- Scope: `/admin`, default `dashboard` tab (All Overview, Today Operations, Money & Analytics). The sibling `finance_product360` (Finance, Money Map, VAT & Promo) was traced only as a consumer of the shared response, not audited as a page. The December 5 consolidation notes are historical context.

## Route-to-data trace

1. Vite `artifacts/panchabindu/src/App.tsx` resolves `/admin` to `AdminErpClient`. Its default `dashboard` tab lazy-loads `AdminCommandDashboard` and gets a role-filtered snapshot from `GET /api/admin/workspace`. Queue links pass filters to the Orders Grid; row actions use the same workspace POST as the Orders Grid.
2. Express `artifacts/api-server/src/routes/imported.ts` mounts `artifacts/api-server/imported/app/api/admin/workspace/route.ts`. The Vercel API gateway imports the bundle of that same Express app; the frontend's `phase4c-service.ts` copy is not the active endpoint implementation and was not edited.
3. `backendRoute` wraps the handler with runtime persistence and marks its snapshots `private, no-store`. Signed sessions and completed first-login setup are required; vendors use their separate workspace. `phase4a-service.ts` supplies role-sanitized orders, queues and visible products. Workspace POST checks session, Origin/CSRF, operation permission, role and domain workflow rules.
4. Finance fields combine ERP orders with the Phase 4B courier/remittance and vendor escrow store and the Phase 4C expense store. The sibling Finance tab consumes the same `moneyMapPnl` and `expenses` fields; it also consumes separate Phase 7 executive accounting and refund data. The audit changed the shared P&L accounting input, not the separate VAT, refund or payout formulas.

## Confirmed changes

| ID | Finding and fix |
| --- | --- |
| OFD-01 | A `courier_return_loss` ledger entry fed both Courier loss and Other expenses, understating net profit by the same amount. The authoritative server classifies it once; logged expenses still sum every recorded entry once. The HTTP test adds 12,345 poisha and checks the isolated P&L delta, the bucket deltas, and the ledger total. |
| OFD-02 | The workspace GET treated all non-Super Admin users as vendors when deciding whether to return ad spend and channel ROAS. It now returns the existing restricted projection to Marketing Managers with `expenses:read`; Packaging gets none. The Dashboard requires an executive projection and Super Admin role for P&L/cash/escrow, hides the unsupported courier reconciliation widget from staff, and no longer presents executive numbers in Today Operations. Unrelated workspace field exposure was left unchanged. |
| OFD-03 | Daily and monthly charts used the browser timezone and could retain an old bucket after midnight. Dhaka calendar keys now drive daily KPIs, comparisons, sales chart, and monthly expense windows. The display distinguishes order value (which can include undelivered orders) from delivered P&L; the cash tooltip describes the server's estimate, not a bank balance. |
| OFD-04 | Staff were shown Confirm/Pack/Ship buttons whose status mutations the server reserves for Super Admin. Those Dashboard controls now match the server role rule; the audit did not expand permissions. The Dashboard view buttons also wrap at narrow widths. |

## Executed verification

Windows, Node `22.20.0`, existing dependencies; no install or lockfile changes.

| Check | Result |
| --- | --- |
| `npm run test:dashboard` | 33/33 with `TZ=America/Los_Angeles`. Includes Dhaka midnight/year boundary, Marketing versus executive widgets, and role-specific status buttons. |
| `npm run test:dashboard:api` | 3/3 on a disposable Express/Vite instance with real fixture sessions. Signed-out 401, vendor 403, `no-store`, Super Admin/Marketing/Packaging finance projection and a courier-loss ledger round trip. |
| `npm run test:admin:roundtrip` | 7/7 on a separate disposable instance, including sanitized staff snapshot. |
| `npm run test:dashboard:browser` | 1/1 headless Microsoft Edge (Chromium), 1440px and 360px. Covers Bangla-to-English toggle, keyboard and pointer view filters, trend range, refresh, queue handoff, and Marketing/executive visibility. No horizontal overflow at 360px or page exceptions in the two tested contexts. |
| `npm run build` | Pass, including workspace typecheck, Express bundle, Vite bundle, and local staging of build artifacts. Vite emitted chunk-size and Print Engine mixed-import warnings. |
| Targeted ESLint and `git diff --check` | Pass. |

## Remaining boundaries

- This is local JSON evidence, using disposable Windows fixture directories, loopback only, auth bypass disabled, no inherited service credentials in fixture processes, and outbound requests blocked. The tracked `.env.example` and existing root `.env.local` were not used for the fixture. The build was local only and generated ignored `dist` outputs.
- No staging/production PostgreSQL or Supabase connection, live courier/SMS/bank traffic, reconciled historical statements, browser matrix beyond Edge/Chromium, or full accessibility audit. No commits, pushes, deployments or migrations.
- Follow up in the sibling Finance audit: compare VAT/executive accounting and vendor balances against the ledgers, verify Marketing's Finance tab permissions end to end, and review whether channel ROAS should be based on order value, delivered sales, or net recognized revenue. The existing channel ROAS formula was not changed here.
- Orders Grid status drill-down groups shipped/out-for-delivery and return-initiated/returned into shared stages. A pre-existing grid date filter can further narrow dashboard drill-downs. The queue handoff is tested separately from these grid behaviors.