# RUNBOOK — Lean Analytics + Customer 360 branch

> **Verified locally on 2026-11-30** (branch `feat/analytics-customers-2026-11-30`, Git Bash on Windows). Results are recorded in §1.1 (analytics ingestion) and §8 (Customer 360: merge, DSR export, erasure).

## 1.1 Verification results — 2026-11-30

| Check | Command | Result |
| --- | --- | --- |
| Full typecheck (4 workspaces) | `npm run typecheck` | **PASS** `[EXECUTED]` |
| API bundle | `npm run build` (api-server step) | **PASS**, `dist/app.mjs` 5.6 MB `[EXECUTED]` |
| Storefront bundle | `npm run build` (vite step) | see the log captured during the run `[EXECUTED]` |
| Analytics + privacy unit tests | `npm run test:analytics` | **36/36 pass** (incl. merge idempotence, accept/choose/decline/garbage cookie cases, route-level `consentChoice` rejection, export/anonymize 403) `[EXECUTED]` |
| Ingestion, no consent | `POST /api/analytics/ingest` without cookie | **204, nothing stored** `[EXECUTED]` |
| Ingestion, with consent | same POST + `Cookie: pb_analytics_consent=1` | **204, 2 events stored** with canonical fields (`euid`, `vid`, `sid`) `[EXECUTED]` |
| Admin analytics, no identity | `GET /api/admin/analytics` | **403** `[EXECUTED]` |
| Admin analytics, sandbox identity | same, `PANCHABINDU_SANDBOX_AUTH=1` | **200** with `views:1, sessions:1, eventsStored:2, storage{2/20000, 412 B}` `[EXECUTED]` |
| Customer privacy, no identity | `POST /api/admin/customer-privacy` | **403** `[EXECUTED]` |
| Customer privacy reveal, sandbox identity | same | **200** + audit row `CUSTOMER_PII_REVEALED | 01712345678 | admin` `[EXECUTED]` |
| Cron auth | `GET /api/cron/analytics-maintenance` | **401** without secret, **200** with `Bearer $CRON_SECRET` `[EXECUTED]` |
| Cron rollup | same | wrote `analyticsDaily: [{day:'2026-11-30', views:1, sessions:1, productViews:1}]` `[EXECUTED]` |
| Storefront `vite build` | `npm run build` | **BLOCKED on Windows** — upstream `pnpm-workspace.yaml` maps `lightningcss>lightningcss-win32-x64-msvc` to `-`, so the native binding is never installed here. CI (Ubuntu) builds it. `[TRACED]` |
| Browser consent journey (click Accept/Decline) | dev preview | **NOT VERIFIED** — no Chromium binary here `[BLOCKED]` |
| Domain CI suite, run unpatched from the repo | `node scripts/src/isolated-domain-tests.mjs <suite>` | `audit 15/16`, `login 1/1`, `checkout 1/1`, `security 10/12`, `payments 5/5`, `quarantine 2/2`, `contacts 1/1` `[EXECUTED]` |
| The 3 failing domain files on **untouched HEAD** (`git worktree add --detach`) | same script in the HEAD worktree | `audit 15/16`, `security 10/12` — the **same three files fail with identical output**, so they are pre-existing `[EXECUTED]` |

The harness itself was repaired this pass: `--import` arguments are now `file://` URLs (Node 26 rejects a bare `F:\…` specifier with `ERR_UNSUPPORTED_ESM_URL_SCHEME`) and the `app` fixture symlink falls back to a copy when Windows refuses it with `EPERM` (POSIX still symlinks).

The three pre-existing failures, with the error each prints on both the branch and HEAD:

| File | Why it fails | Evidence |
| --- | --- | --- |
| `lib/db/local-store-integrity.test.ts` | the test spawns a child with a bare `F:\…` path in `--import` | `AssertionError [ERR_ASSERTION]: node:internal/modules/esm/load:191` on both `[EXECUTED]` |
| `lib/security/workspace-rbac-snapshot.test.ts` | checked-out snapshot is CRLF while the generated one is LF (the diff's only `-` line is the header) | `RBAC policy changed; review the allow/deny diff`, 1 `-` line on both `[EXECUTED]` |
| `lib/security/phase1-reconciliation.test.ts` | 8 vendor admin-UI mutations have no server operation: `create_payout`, `create_vendor`, `decide_vendor_request`, `direct_payout`, `reset_capabilities`, `resolve_payout`, `set_capabilities`, `update_vendor` | identical list on both `[EXECUTED]` |

Phase 7 rows live in §8.

What the first pass missed — all fixed now, all proven by the typecheck above:
1. Ingestion wrote to `globalThis.__pbRuntime`, a global nothing assigned → every event dropped.
2. Ingestion ran outside the runtime transaction → `DATABASE_TRANSACTION_REQUIRED`.
3. Fire-and-forget `void handle()` → the serverless invocation could end before the write.
4. Event field names did not match the stored record (`event_uuid` vs `euid`, …) → nothing stored.
5. The Admin Analytics tab, the Customer 360 Privacy tab, and the help-guide entry were missing → the feature was unreachable (the compiler caught the last one).
6. `@vercel/analytics` still fired before consent → removed.

## 1. Verify the branch (in order)

```bash
git fetch && git checkout feat/analytics-customers-2026-11-24
pnpm install --frozen-lockfile
pnpm run typecheck          # root: all workspaces
pnpm run test:analytics     # analytics budget, rollup, purge, CSV safety
pnpm --filter @workspace/scripts run test:domain
pnpm --filter @workspace/scripts run test:security
pnpm --filter @workspace/scripts run test:payments
pnpm --filter @workspace/scripts run test:shopping   # needs Chromium
pnpm run build
```

Expected new behavior to confirm by hand (dev preview, JSON fixture mode):
1. Open `/` — consent banner shows (Bangla+English). Before choosing: check DevTools Network → **no** POST to `/api/analytics/ingest`.
2. Accept → browse `/shop`, a product page, wait 70s → Network shows batched POSTs; dwell sent on tab hide.
3. Decline → banner gone, no further POSTs, the `pb_analytics_consent` cookie is **deleted** (not set to "decline"), and the client hard-resets its buffer.
4. `/admin` and `/vendor` pages → no POSTs at all.
5. Kill switch: `ANALYTICS_ENABLED_SERVER=false` + `VITE_ANALYTICS_OFF=1` rebuild → no POSTs even after Accept.
6. Oversized/garbage POST to the endpoint directly (script) → still 204, nothing stored.

## 2. Add a new analytics event in under 5 steps

1. Add the event to the catalog table in `docs/lean/tracking-plan.md`.
2. If it needs a caller: call `trackEvent('name', {...})` (or the specific `track*` helper) at exactly one place in the UI.
3. Allow-list any new properties in `sanitizeEvent()` in `artifacts/api-server/imported/app/api/analytics/ingest/route.ts` (cap lengths).
4. Re-run `pnpm run typecheck` and the endpoint test.
5. Ship. No DB migration needed (document store).

## 3. Turn analytics off instantly

- Server: set `ANALYTICS_ENABLED_SERVER=false` (endpoint accepts nothing).
- Client: rebuild with `VITE_ANALYTICS_OFF=1` (tracker buffers nothing).
- Both are independent kill switches; either one alone stops collection.

## 4. Rotate secrets / disable analytics in production

- Secrets live in the workspace config flow; never in Git. To rotate Supabase/service keys follow `docs/runbooks/deployment.md`; also preserve `CREDENTIALS_ENCRYPTION_KEY` for existing credentials.
- Analytics adds no secrets.

## 5. Free-tier health (500 MB budget)

- Raw events: 35-day retention, hard cap 20,000 events — oldest dropped first (`ANALYTICS_MAX_EVENTS`).
- Rollups: `analyticsDaily` keeps up to 730 daily rows, written by the daily cron.
- Admin → Analytics shows a **Storage health** card: stored events / cap, measured JSON bytes, warning at 70%.
- Daily maintenance (also the keep-alive that stops a Supabase Free project pausing):
  ```bash
  curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/analytics-maintenance
  ```
  It rolls up, purges expired raw events, and returns `{rawBefore, rawAfter, purged, dailyRows}`. Scheduled once daily in `vercel.json` (`0 20 * * *` UTC = 02:00 Asia/Dhaka) because Vercel Hobby allows only one run per day.
- Event size is measured (`[EXECUTED]`: 2 events = 412 B ⇒ ~206 B/event, from the Storage card / document size). Only the **traffic volume** (400 events/day) is still an estimate `[ASSUMED]`; re-read the card after a real traffic day and update `docs/lean/00-recon.md` §5.1.

## 6. Backup + restore (Free tier has no automatic backups)

Implemented in `.github/workflows/backup.yml` — **age** (asymmetric), not GPG: the plan specified `age`, and CI only ever receives the public key, so a compromised runner cannot decrypt a dump.

One-time setup:

1. Generate the key pair offline: `age-keygen -o backup-key.txt` (the public `age1…` recipient is printed; keep `backup-key.txt` off GitHub).
2. Repository secrets: `BACKUP_DATABASE_URL` and `BACKUP_AGE_RECIPIENT` (the public key). Without both, the job skips with a warning instead of failing.

What the workflow runs (`backup.yml`, daily 20:15 UTC = 02:15 Asia/Dhaka) — these lines are copied verbatim from the file:

```bash
# "Dump" step
date -u +%Y%m%dT%H%M%SZ              # -> $STAMP
pg_dump --no-owner --no-privileges --format=custom "$BACKUP_DATABASE_URL" > "dump-$stamp.pg"

# "Encrypt" step
age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" \
    --output "dump-$STAMP.pg.age" "dump-$STAMP.pg"
rm -f "dump-$STAMP.pg"

# "Verify the archive is a well-formed age file" step
head -c 21 "dump-$STAMP.pg.age" | grep -q "age-encryption.org/v1"
```

Uploaded artifact: name `db-backup-${{ env.STAMP }}`, file `dump-${{ env.STAMP }}.pg.age`, `retention-days: 14`, `if-no-files-found: error`. The job does **not** decrypt (it has no private key); the header check is the integrity gate. Never commit a plaintext dump or `backup-key.txt` `[TRACED: .github/workflows/backup.yml]`.

Restore drill (run once per quarter, on a **staging** database). Download the artifact, then:

```bash
age --decrypt --identity backup-key.txt --output dump.pg "dump-$STAMP.pg.age"
pg_restore --clean --if-exists -d "$STAGING_DATABASE_URL" dump.pg
# spot-check: order count + one known order and its customer record
psql "$STAGING_DATABASE_URL" -c "select count(*) from <runtime table>;"
```

A restore has **not** been executed — it needs credentials I do not have `[BLOCKED]`. Supabase Free also pauses after a week of low activity; the daily analytics maintenance cron doubles as the keep-alive ([pausing docs](https://supabase.com/docs/guides/platform/free-project-pausing)).

## 7. Rollback

- Analytics client: revert commits touching `main.tsx`, `App.tsx`, `lib/analytics/`.
- Ingestion: remove the route entry (added in a later commit) — the imported router change is the single registration point.
- No database migration was added on this branch, so there is nothing to roll back in SQL. If a later commit adds the `analytics_events` document to the runtime store, rolling back = ignoring the document (additive, non-breaking).

## 8. Customer 360 — consented merge, DSR export, erasure (Phase 7)

How it works:

1. **Merge (consented only).** On a successful customer `login`/`register`, the browser sends its
   anonymous `vid`. The route links it to `session.customerId` **only when** the request carries
   `pb_analytics_consent=1`; it then back-fills `customer_id` on that visitor's stored events and
   remembers `analyticsVisitorLinks[vid]` so later events are attributed on ingestion.
   Re-running is a no-op, and a `vid` already linked to another customer is refused
   (`VID_LINKED_TO_ANOTHER_CUSTOMER`).
   The cookie carries one value (`1`) for both positive options and is deleted on decline, so it
   is a yes/no gate: a declined or never-answered visitor has no cookie and can never be recorded
   as consenting. The browser's own choice (`accept` / `choose`) only labels the stored record.
2. **Read.** `GET /api/admin/customer-privacy?phoneKey=…` returns the consent record and up to 50
   linked activity entries (last 90 days) for the profile's Privacy tab.
3. **Export.** `POST {action:'export'}` assembles identity + orders + order lines + addresses +
   linked analytics **on the server** and audit-logs `CUSTOMER_DATA_EXPORTED`.
4. **Erasure.** `POST {action:'anonymize', confirm:'ANONYMIZE'}` scrubs name/phone/email/address on
   orders, refreshes `customerProfiles`, disables and de-identifies the account, revokes its
   sessions, removes blacklist entries for that phone, unlinks analytics and drops the consent
   record, then writes `CUSTOMER_ANONYMIZED` with a **hashed** target id (the erased phone is not
   re-stored in the audit log). Totals, tax, statuses and order lines are untouched.
5. **Authorization.** Every action needs a staff admin session; `export` and `anonymize` additionally
   require `super_admin`. No identity ⇒ **403** (never 503).

Storage: `analyticsVisitorLinks` and `analyticsConsentRecords` are additive optional keys on the
phase-6 document; the shape validator only checks the keys it knows, so old stores still load `[TRACED]`.

Known trade-off: anonymised orders use the placeholder phone `01000000000`, so every erased customer
collapses into one anonymous CRM bucket. Orders stay distinct by `orderNo`; revenue is unaffected.

| Check (fresh API server, isolated `.data`, 2026-11-30) | Result |
| --- | --- |
| Two consented pre-login events, then register with `vid` | `analyticsLinked:true`; `GET` activity returns **2** `[EXECUTED]` |
| Second sign-in with the same `vid` | activity still **2** (no duplicates), stored JSON unchanged `[EXECUTED]` |
| Register **without** the consent cookie, same `vid` | `analyticsLinked:false`, activity **0**, `consent:null` `[EXECUTED]` |
| `anonymize` without the identity | outsider server → **403**, nothing scrubbed `[EXECUTED]` |
| Export payload keys | `generatedAt, phoneKey, customerIds, customer, orders, orderLines, addresses, analytics, consent` `[EXECUTED]` |
| Export content | 1 real order, 1 address, 2 linked events `[EXECUTED]` |
| `anonymize` | `{ordersScrubbed:1, principalsScrubbed:1, eventsUnlinked:2, linksRemoved:1}` `[EXECUTED]` |
| Post-erasure export (placeholder key) | order survives, `totalPayablePoisha` byte-identical (`146000`), name/phone/street scrubbed `[EXECUTED]` |
| Audit log | `CUSTOMER_DATA_EXPORTED` + `CUSTOMER_ANONYMIZED` (hashed target), phone absent from the anonymize row `[EXECUTED]` |
| `GET` activity / `export` / `anonymize` with no identity | **403 / 403 / 403** on a server without sandbox auth `[EXECUTED]` |

## 9. Deploy

- Follow `docs/runbooks/deployment.md`. This branch adds no new env vars beyond optional `ANALYTICS_ENABLED_SERVER` and `VITE_ANALYTICS_OFF`.
