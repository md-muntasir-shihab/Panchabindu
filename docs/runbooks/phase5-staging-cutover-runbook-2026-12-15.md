# Phase 5 Operator Runbook — Staging Validation & Production Cutover Preparation

- **Release Branch:** `release/ci-recovery-and-phase4-5` (based on `origin/main` `f2af0b7e759891fecabf7c02b6a7107e79b17377`, post-PR #147; original audit branch `panchabindu_full_system_audit` preserved intact at `2ddddff`)
- **Target Branch:** `main` (`f2af0b7e759891fecabf7c02b6a7107e79b17377`)
- **CI Recovery Included:** Fixes CI run `#49508602851` (`scripts/src/vercel-handler.test.mjs:44`) by building `@workspace/panchabindu` + staging `dist/` + `prepare-vercel-ssr.mjs` before `vercel-handler.test.mjs`, blocking dev `/src/main.tsx` fallback in production `html-shell.ts`, and strengthening concrete `/api/html` assertions.
- **Associated Documents:**
  - PR Draft & CI Requirements: `docs/audit/pr-draft-panchabindu-audit-2026-12-15.md`
  - Historical Reconciliation Worksheet: `docs/audit/historical-reconciliation-worksheet-2026-12-15.md`
  - Release-Candidate Checklist & Backlog: `docs/audit/release-candidate-2026-12-15.md`
  - Master Registry & A–O Audit: `docs/audit/swarm-2026-12-15/MASTER-REGISTRY.md`, `docs/audit/a-o-audit-2026-12-15.md`

> **SAFETY BOUNDARY:** Nothing in this runbook has been executed against production. **Do not merge to `main`, deploy, push secrets, or run SQL against staging/production without explicit operator approval at each gated step.**

---

## Section 1 — Automated Local Preparation vs Operator-Gated Actions

| Step | Task | Owner | Approval Required? | Status |
|---|---|---|---|---|
| 0 | Verify branch, HEAD, clean tree & run all 51 Phase 3 + 27 Phase 4 tests | Agent | No (local isolated) | **COMPLETE** (`[EXECUTED]`) |
| 1 | Prepare PR diff review, PR draft, secrets checklist, SQL plan, smoke/reconciliation runbook | Agent | No (docs only) | **COMPLETE** |
| 2 | Push `panchabindu_full_system_audit` to `origin` & open PR → `main` | Operator (or Agent w/ approval) | **YES — Explicit Approval** (modifies remote GitHub) | **PENDING APPROVAL** |
| 3 | Configure GitHub Actions Secrets & Variables (`REG-024`, `REG-063`) | Operator only | **YES — `[BLOCKED-AUTH]`** | **PENDING OPERATOR** |
| 4 | Take encrypted pre-migration `pg_dump` backup & run disposable/staging restore drill | Operator only | **YES — `[BLOCKED-AUTH]`** | **PENDING OPERATOR** |
| 5 | Apply `0012` → `0013` → `0014_audit_hardening.sql` to **Staging** Supabase + verify | Operator only | **YES — `[BLOCKED-AUTH]`** | **PENDING OPERATOR** |
| 6 | Deploy Staging preview & run smoke tests, `audit:lhci`, and API reconciliation | Operator only | **YES — `[BLOCKED-AUTH]`** | **PENDING OPERATOR** |
| 7 | Apply encrypted backup + `0012` → `0013` → `0014` to **Production** Supabase + Advisors | Operator only | **YES — `[BLOCKED-AUTH]`** (irreversible prod window) | **PENDING OPERATOR** |
| 8 | Merge PR to `main` (triggers Vercel prod deploy) & run post-deploy smoke + Historical Reconciliation Worksheet | Operator only | **YES — `[BLOCKED-AUTH]`** | **PENDING OPERATOR** |

---

## Section 2 — Step-by-Step PR Preparation & CI Verification

### Prerequisites
- Local audit branch `panchabindu_full_system_audit` is clean (`git status --short` empty).
- Local `gh` CLI is **not installed** on this workstation (`gh NOT installed`), so PR creation must be performed via the GitHub Web UI after `git push` (or after installing `gh`).
- Verify `vercel.json` branch protection: `"git": { "deploymentEnabled": { "*": false, "main": true } }` — pushing `panchabindu_full_system_audit` runs GitHub Actions CI **without** consuming a Vercel deployment.

### Commands (Run Only After Explicit Approval to Push)
```powershell
# 1. Final pre-push verification on isolated audit branch
git branch --show-current
git status --short
pnpm run audit:gitleaks:tree

# 2. Push audit branch to origin (GATED — requires explicit approval)
git push -u origin panchabindu_full_system_audit
```
Then open the PR using the exact title and body in `docs/audit/pr-draft-panchabindu-audit-2026-12-15.md`:
- **Option A (GitHub Web UI):** Open `https://github.com/md-muntasir-shihab/Panchabindu/compare/main...panchabindu_full_system_audit` → paste title & body from `docs/audit/pr-draft-panchabindu-audit-2026-12-15.md` → Create Pull Request (**do NOT merge yet**).
- **Option B (`gh` CLI, if installed on operator machine):**
  ```bash
  gh pr create --base main --head panchabindu_full_system_audit \
    --title "fix(audit): resolve P0/P1/P2 financial, security, database, UI and CI defects (full-system audit 2026-12-15)" \
    --body-file docs/audit/pr-draft-panchabindu-audit-2026-12-15.md
  ```

### PR Verification Criteria
- Both GitHub Actions jobs in `.github/workflows/ci.yml` pass on the PR:
  - `verify` (`Typecheck, tests and builds`) = **PASS**
  - `secrets` (`Secret scan` with `gitleaks/gitleaks-action@v2` and `.gitleaks.toml`) = **PASS**
- Confirm locally (before merge) that the 5 new regression suites also passed on the exact code HEAD (`2f01c8a`): `test:fin:regressions`, `test:be:regressions`, `test:fe:regressions`, `test:db:hardening`, `test:qa:regressions`.

---

## Section 3 — GitHub Secrets, Variables & Runtime Env Checklist (`[BLOCKED-AUTH]`)

> **Never commit secret values, paste keys into terminals/logs, or share `backup-key.txt` in Git.**

### 3A. GitHub Repository Secrets (`Settings → Secrets and variables → Actions → Secrets`)
| Secret Name | Workflow(s) | Format / Constraint | How to Obtain / Rotate |
|---|---|---|---|
| `BACKUP_DATABASE_URL` | `backup.yml` | Postgres connection string (`postgresql://...`) to Supabase Direct or Session Pooler (port `5432`, NOT transaction pooler `6543` for `pg_dump`) | Supabase Dashboard → Project Settings → Database → Connection string |
| `BACKUP_AGE_RECIPIENT` | `backup.yml` | Public key starting with `age1...` | Generated offline: `age-keygen -o backup-key.txt` (keep `backup-key.txt` offline in password manager; **only** upload `age1...` public key to GitHub) |
| `OWNER_INCIDENT_SECRET` | `backup.yml`, `uptime.yml` | High-entropy random string (`>= 32` chars), matching Vercel env `OWNER_INCIDENT_SECRET` | `openssl rand -hex 32` |
| `OWNER_NOTIFICATION_CRON_SECRET` | `owner-notifications.yml` | High-entropy random string (`>= 24` chars), matching Vercel/app cron secret | `openssl rand -hex 32` |

*(Note: `GITHUB_TOKEN` is provisioned automatically by GitHub Actions for `ci.yml` and `uptime.yml`.)*

### 3B. GitHub Repository Variables (`Settings → Secrets and variables → Actions → Variables`)
| Variable Name | Workflow(s) | Expected Value | Notes |
|---|---|---|---|
| `OWNER_NOTIFICATIONS_ENABLED` | `backup.yml`, `owner-notifications.yml`, `uptime.yml` | `true` | Must equal string `'true'` for incident reporting & delivery queue to run on `main` |
| `OWNER_NOTIFICATION_BASE_URL` | `backup.yml`, `owner-notifications.yml`, `uptime.yml` | `https://<production-domain>` (e.g. `https://panchabindu.vercel.app`) | Must start with `https://`, no trailing slash issues |
| `UPTIME_BASE_URL` | `uptime.yml` | `https://panchabindu.vercel.app` (or attached primary domain) | Defaults to `https://panchabindu.vercel.app` if unset |
| `UPTIME_EXTRA_HOSTS` | `uptime.yml` | `""` or comma-separated informational hosts (e.g. `panchabindu.com`) | Informational only; never fails uptime run |

### 3C. Vercel Staging / Production Runtime Environment Names (from `.env.example` & `docs/runbooks/deployment.md`)
Verify these names (values in Vercel Project Settings only):
- **Core Persistence & Auth (Required for Production):** `PANCHABINDU_PERSISTENCE=postgres`, `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CREDENTIALS_ENCRYPTION_KEY` (preserve existing key — rotating without re-encrypting breaks stored TOTP/vault secrets!), `APP_URL`, `CORS_ALLOWED_ORIGINS`, `CRON_SECRET` (`>= 24` chars).
- **Must remain OFF / UNSET in Production:** `PANCHABINDU_ENABLE_SANDBOX_AUTH`, `PANCHAGARH_ENABLE_SANDBOX_AUTH`, `NEXT_PUBLIC_ENABLE_DEMO_MODE`, `PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD`, `PANCHABINDU_BOOTSTRAP_VENDOR_PASSWORD` (after initial setup).
- **Optional / Feature-Gated:** `OWNER_INCIDENT_SECRET`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `RESEND_FROM_EMAIL`, `OWNER_PUSH_VAPID_PUBLIC_KEY`, `OWNER_PUSH_VAPID_PRIVATE_KEY`, `OWNER_PUSH_VAPID_SUBJECT`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SENTRY_DSN`, `VITE_SENTRY_DSN`, `PDF_TRUSTED_TRACKING_ORIGIN`, `PDF_PUBLIC_BASE_URL`, `PDF_MEDIA_ALLOWED_ORIGINS`, courier & messaging keys (`STEADFAST_*`, `PATHAO_*`, `REDX_ACCESS_TOKEN`, `TEXTBEE_*`, `WHATSAPP_CLOUD_*`, `GOOGLE_SHEETS_*`).

### 3D. Workflow Verification After Setting Secrets/Vars
1. Run **Actions → Encrypted database backup (`backup.yml`) → Run workflow** on default branch.
2. Confirm step `Verify the archive is a well-formed age file` passes and artifact `db-backup-<STAMP>` (`dump-<STAMP>.pg.age`) is downloadable.
3. Run **Actions → Uptime (`uptime.yml`) → Run workflow** and confirm `home`, `health`, `diagnostics` report healthy (`200`) and `keep-alive` reports `postgres, active`.

---

## Section 4 — Backup & Restore Verification (MANDATORY Before Any Migration)

Execute against **Staging** (and take a fresh encrypted backup of Production before any production SQL):

```bash
# 1. Create encrypted pre-migration backup locally (uses offline age public key)
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
pg_dump --no-owner --no-privileges --format=custom "$TARGET_DATABASE_URL" > "dump-$STAMP.pg"
age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "dump-$STAMP.pg.age" "dump-$STAMP.pg"
rm -f "dump-$STAMP.pg"
head -c 21 "dump-$STAMP.pg.age" | grep -q "age-encryption.org/v1" && echo "AGE_HEADER_OK"

# 2. Restore drill into an ISOLATED DISPOSABLE / STAGING database (NEVER production!)
age --decrypt --identity /path/to/offline/backup-key.txt --output "restore-test-$STAMP.pg" "dump-$STAMP.pg.age"
pg_restore --clean --if-exists --no-owner --no-privileges -d "$DISPOSABLE_STAGING_DATABASE_URL" "restore-test-$STAMP.pg"
rm -f "restore-test-$STAMP.pg"
```

### Restore Verification SQL (Run on `$DISPOSABLE_STAGING_DATABASE_URL`)
```sql
SELECT
  id,
  revision,
  updated_at,
  (SELECT count(*) FROM jsonb_object_keys(documents)) AS doc_count
FROM public.erp_runtime_state
WHERE id = TRUE;

-- Validate all 10 runtime documents pass strict shape & integer-poisha checks
SELECT public.erp_validate_runtime_documents(documents)
FROM public.erp_runtime_state
WHERE id = TRUE;
```
**Pass Criterion:** `doc_count = 10`, `revision > 0`, `erp_validate_runtime_documents` returns void with 0 errors.

---

## Section 5 — Safe Staging Migration Execution Plan (`0012` → `0013` → `0014`)

### 5A. Pre-Flight Inspection (READ-ONLY on Target DB)
Run these checks on Staging first (and later on Production before prod cutover):

```sql
-- Check whether 0011, 0012, 0013, 0014 prerequisites / targets already exist
SELECT
  to_regclass('public.erp_runtime_state') IS NOT NULL AS has_0009_runtime,
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'upazilas' AND column_name = 'is_metropolitan_thana'
  ) AS has_0011_geo,
  to_regclass('public.erp_print_snapshot_archive') IS NOT NULL AS has_0012_print_archive,
  (
    SELECT count(*) = 0
    FROM pg_default_acl d
    JOIN pg_roles r ON r.oid = d.defaclrole
    WHERE r.rolname = 'postgres'
      AND d.defaclobjtype IN ('r', 'S')
      AND d.defaclacl::text ~ '(anon|authenticated|PUBLIC)='
  ) AS has_0013_least_privilege,
  to_regprocedure('public.erp_validate_single_runtime_document(text,jsonb)') IS NOT NULL AS has_0014_validator;
```
- **If `has_0009_runtime = FALSE`:** Stop. Base schema `0001`–`0010` is not initialized.
- **If `has_0011_geo = FALSE`:** Apply `artifacts/api-server/supabase/migrations/0011_geo_thana_expansion.sql` first (before `0014`, because `0014` updates `public.upazilas.is_metropolitan_thana`).
- **Pre-check `0014` stock invariant on live data (READ-ONLY) BEFORE applying `0014`!**  
  `0014` adds `stockAvailable <> stockOnHand - stockReserved` validation on `erp-store.json` commits. Verify no existing variant violates this invariant first:
  ```sql
  SELECT
    p->>'id' AS product_id,
    v->>'variantId' AS variant_id,
    (v->>'stockOnHand')::bigint AS stock_on_hand,
    (v->>'stockReserved')::bigint AS stock_reserved,
    (v->>'stockAvailable')::bigint AS stock_available
  FROM public.erp_runtime_state s,
       jsonb_array_elements(s.documents->'erp-store.json'->'products') p,
       jsonb_array_elements(p->'variants') v
  WHERE s.id = TRUE
    AND (v->>'stockAvailable')::bigint <> (v->>'stockOnHand')::bigint - (v->>'stockReserved')::bigint;
  ```
  **Pass Criterion:** `0` rows returned. (If any row is returned, inspect and reconcile stock counts before applying `0014`.)

### 5B. Execution Order (Single-Transaction Files)
Apply only migrations that showed `FALSE` in pre-flight, strictly in filename order:

```bash
# 1. Apply 0012 ONLY if has_0012_print_archive = FALSE (NOT IF NOT EXISTS-guarded; locks erp_runtime_state briefly to backfill)
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f artifacts/api-server/supabase/migrations/0012_print_snapshot_archive.sql

# 2. Apply 0013 ONLY if has_0013_least_privilege = FALSE (idempotent REVOKE)
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f artifacts/api-server/supabase/migrations/0013_future_public_objects_least_privilege.sql

# 3. Apply 0014 (all CREATE OR REPLACE / DROP POLICY IF EXISTS / CREATE POLICY / idempotent UPDATEs)
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f artifacts/api-server/supabase/migrations/0014_audit_hardening.sql
```

### 5C. Post-Migration Verification SQL
```sql
-- 1. Confirm 0012 archive backfill & immutability trigger
SELECT count(*) AS archived_snapshots FROM public.erp_print_snapshot_archive;

-- 2. Confirm 0013 default privileges contain no anon/authenticated/PUBLIC grants for role postgres
SELECT defaclobjtype, defaclacl
FROM pg_default_acl d
JOIN pg_roles r ON r.oid = d.defaclrole
WHERE r.rolname = 'postgres';

-- 3. Confirm 0014 metro thanas & null URLs normalized
SELECT
  count(*) FILTER (WHERE id >= 5000 AND is_metropolitan_thana) AS metro_true_count,
  count(*) FILTER (WHERE id >= 5000 AND NOT is_metropolitan_thana) AS metro_false_count,
  count(*) FILTER (WHERE url = 'null') AS literal_null_urls
FROM public.upazilas;
-- Expected: metro_false_count = 0, literal_null_urls = 0.

-- 4. Confirm 0014 fn_set_updated_at search_path & REVOKE
SELECT p.proname, p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('fn_set_updated_at', 'erp_commit_runtime_state', 'erp_validate_single_runtime_document');
-- Expected: proconfig includes search_path=public, pg_temp on all three.

-- 5. Confirm private buckets & RLS enabled on all public tables (REG-030)
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public' AND NOT rowsecurity;
-- Expected: 0 rows.

SELECT id, name, public
FROM storage.buckets
WHERE id IN ('public-catalog-media', 'product-staging', 'private-ops-evidence');
-- Expected: public-catalog-media -> public=true; product-staging & private-ops-evidence -> public=false.
```
Also open **Supabase Dashboard → Advisors → Security Advisor & Performance Advisor** and verify `0` critical/high findings.

### 5D. Exact Migration Rollback Procedures
- **Rollback `0014_audit_hardening.sql` (non-destructive; no data/columns dropped):**
  1. Re-apply `erp_validate_runtime_values`, `erp_validate_runtime_documents`, and `erp_commit_runtime_state` function definitions from `artifacts/api-server/supabase/migrations/0009_runtime_transactions_and_access.sql` lines 22–215 (restores prior validation behavior).
  2. Optionally `DROP FUNCTION IF EXISTS public.erp_validate_single_runtime_document(TEXT, JSONB);` and re-apply `fn_current_role_slug()` + original policies from `0007_rls_policies.sql` / `0008_phase2_schema_rls_and_gl_completion.sql`.
  3. Restore `fn_set_updated_at` original definition from `0001_enums_and_extensions.sql:156-164` (`ALTER FUNCTION public.fn_set_updated_at() RESET search_path;`).
- **Rollback `0013_future_public_objects_least_privilege.sql`:** documented verbatim in `docs/runbooks/security-baseline.md:19-26`.
- **Rollback `0012_print_snapshot_archive.sql`:** only needed if pre-deploy rollback is required — `DROP TRIGGER IF EXISTS erp_runtime_archive_print_snapshots ON public.erp_runtime_state; DROP FUNCTION IF EXISTS public.erp_commit_print_runtime_state(BIGINT, JSONB), public.erp_list_print_snapshot_archive(TEXT, TIMESTAMPTZ, TEXT, INTEGER), public.erp_archive_runtime_print_snapshots(), public.erp_archive_print_rows(JSONB, BOOLEAN), public.erp_print_archive_immutable(); DROP TABLE IF EXISTS public.erp_print_snapshot_archive;` (or restore from pre-migration `dump-$STAMP.pg.age`).

---

## Section 6 — Staging Smoke Tests, Lighthouse Audit & Financial Reconciliation

Set `STAGING_URL="https://<your-staging-host>"` (no trailing slash).

### 6A. Read-Only Infrastructure & Security Smoke Checks
```bash
# 1. Health & keep-alive
curl -fsS "$STAGING_URL/api/healthz"        # Expect: {"status":"ok"}
curl -fsS "$STAGING_URL/api/health"         # Expect: database.mode="postgres", database.active=true

# 2. Diagnostics GET + POST body delivery probe (15 bytes)
curl -fsS "$STAGING_URL/api/diagnostics"    # Expect: ok=true, configuration.persistenceMode="postgres", sandboxAuthEnabled=false
curl -fsS -X POST "$STAGING_URL/api/diagnostics" -H 'Content-Type: application/json' --data '{"probe":"ok"}'
# Expect: ok=true, receivedBytes=14

# 3. Security headers & fail-closed gates
curl -fsSI "$STAGING_URL/" | grep -iE "x-frame-options|x-content-type-options|content-security-policy|strict-transport-security"
# Unauthenticated admin endpoints MUST reject (401/403):
curl -s -o /dev/null -w "%{http_code}\n" "$STAGING_URL/api/admin/system-health"   # Expect: 403
curl -s -o /dev/null -w "%{http_code}\n" "$STAGING_URL/api/admin/executive"       # Expect: 403
curl -s -o /dev/null -w "%{http_code}\n" "$STAGING_URL/api/admin/vendor-payouts"  # Expect: 403
# Fail-closed courier cron (no secret -> 401/403/503):
curl -s -o /dev/null -w "%{http_code}\n" "$STAGING_URL/api/cron/courier-status"   # Expect: 503 (or 401)
```

### 6B. Authenticated Staging Functional Smoke Checks (Using Disposable Test Accounts on Staging Only)
1. **Super Admin System Health:** `GET $STAGING_URL/api/admin/system-health` (authenticated Super Admin cookie) → confirm `supabase_db` status `healthy`, `media_storage` lists `public-catalog-media`, `product-staging`, `private-ops-evidence`, zero `degraded` checks.
2. **Auth & Logout Hygiene (`REG-042`, `REG-043`, `REG-064`, `REG-066`, `REG-067`):**
   - Test wrong password & unknown username on Admin login → identical generic error message.
   - Open Forgot Password inside Admin, Vendor, and Customer login screens → confirm submit triggers network request (no nested `<form>` deadlock).
   - Log in as Vendor A → log out → verify Vendor B sees zero stale `authMeta`/`payoutAmount`/CSRF state.
   - Log in as Customer → log out → verify `localStorage` has no leftover `bg_recent_orders` or `bg_saved_addresses`.
3. **Storefront Checkout & Bangla Money Math (`REG-070`, `REG-071`, `REG-078`):**
   - Enter Bangla digits `১২৩.৫০` in manual bKash amount → verify Order Summary matches Step 3 and exact poisha `12350` is sent.
4. **Admin Print & Order Freeze (`REG-037`, `REG-065`):**
   - Attempt editing unit price/qty on a `shipped` or `delivered` staging order → confirm HTTP 400/409 refusal.
   - Generate single & bulk print PDF on staging → verify Bangla glyphs render cleanly and `erp_print_snapshot_archive` increments.

### 6C. Staging Lighthouse Audit (`REG-059`, `REG-060`)
> Note: `pnpm run audit:lhci` uses `lighthouserc.json` which starts a local `node server.ts` against `127.0.0.1:3000`. To audit **Staging** without launching a local server, run `lhci collect` directly against `$STAGING_URL`:
```bash
pnpm exec lhci collect \
  --url="$STAGING_URL/" \
  --url="$STAGING_URL/shop" \
  --numberOfRuns=1 \
  --settings.chromeFlags="--headless=new --no-sandbox"
```
Record Performance, Accessibility, Best Practices, SEO, LCP, and CLS scores as baseline evidence for Wave 2 (`REG-060`).

### 6D. API Financial Reconciliation Procedure (Staging & Post-Cutover Production)
Using an authenticated `super_admin` session (with Origin + CSRF headers for `POST`):
```bash
# 1. Inspect live reconciliation findings, counts & GL trial balance (READ-ONLY)
curl -fsS -b admin-cookies.txt "$STAGING_URL/api/admin/executive?range=30" \
  | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log({counts:d.reconciliation?.counts, trialBalance:d.reconciliation?.trialBalance, alerts:d.alerts?.map(a=>a.code)});"

# 2. Inspect Vendor Payout Register & orphaned-hold rollups (READ-ONLY)
curl -fsS -b admin-cookies.txt "$STAGING_URL/api/admin/vendor-payouts" \
  | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log({totals:d.totals, vendors:d.vendorRollups?.length});"

# 3. Capture immutable audit snapshot of reconciliation state (POST — writes audit log only, never mutates money)
curl -fsS -b admin-cookies.txt -X POST "$STAGING_URL/api/admin/executive" \
  -H "Origin: $STAGING_URL" -H "X-CSRF-Token: $ADMIN_CSRF_TOKEN" \
  -H "Content-Type: application/json" --data '{"action":"capture"}'
```
Then complete all 4 tables in `docs/audit/historical-reconciliation-worksheet-2026-12-15.md` using real bank/bKash/courier settlement statements.

---

## Section 7 — Production Blockers vs Acceptable Deferred Work (23 Deferred + 2 Blocked + 1 Partial)

### 7A. Production Certification Blockers (MUST Complete Before Production Sign-Off)

| ID | Priority | Status | Why It Blocks Production Certification | Required Operator Action |
|---|---|---|---|---|
| **`REG-030`** | P2 | `blocked` (`[BLOCKED-AUTH]`) | Live production Supabase state (`0012`, `0013`, `0014_audit_hardening.sql`), RLS coverage, private bucket visibility (`product-staging`, `private-ops-evidence`), and Security/Performance Advisors have not been verified in this session. | Execute Sections 4 & 5 against Staging then Production Supabase; record SQL outputs & Advisor results. |
| **`REG-024`** | P1 | `partial` (`[BLOCKED-AUTH]`) | Code is complete (10-doc SHA-256 snapshot + `backup.yml` fail-closed non-zero exit), but automated daily encrypted backups and outage notifications cannot run until GitHub Secrets & Variables are configured. | Configure the 4 GitHub Secrets & 4 Variables in Section 3; trigger & verify `backup.yml` and `uptime.yml`. |
| **`REG-063`** | P3 | `blocked` (`[BLOCKED-AUTH]`) | Remote GitHub Actions workflow runs, secrets/vars presence, and scheduled `uptime.yml` / `owner-notifications.yml` health could not be verified (`gh` CLI absent). | Verify live GitHub Actions tab after PR merge & secret setup; confirm green `CI`, `backup.yml`, `uptime.yml`, `owner-notifications.yml`. |
| **Historical Reconciliation** | Ops Gate | `[BLOCKED-AUTH]` | Real production payouts, `PAYOUT_HOLD` entries, courier remittances (`cod:external:unverified`), and customer refunds must be tied out against external bank/bKash/courier statements. | Complete Worksheets A–D in `docs/audit/historical-reconciliation-worksheet-2026-12-15.md`. |

### 7B. Acceptable Deferred Work — Wave 2 Backlog (23 Confirmed Non-Blocking Items)

#### Deferred P2 Items (8 — Acceptable Post-Launch / Wave 2)
| ID | Summary | Why Acceptable to Defer | Target Wave |
|---|---|---|---|
| `REG-085` | Storefront live WCAG 2.1 AA axe contrast/label polish | Visual a11y refinement; Admin/Vendor already 0 axe violations; zero functional/security risk | Wave 2A (UI polish) |
| `REG-079` | Checkout line items render `localStorage` unit price vs server `quote.subtotalPoisha` + `item.imageUrl` sanitization | Server quote & order persistence remain 100% authoritative; display consistency polish | Wave 2A (Storefront) |
| `REG-008` | Excess promo discount > platform margin in `orderLines.lineDiscountPoisha`; Print Slip Part 3 proportional recompute; 3 profit formulas | Customer payable & vendor payable snapshots remain exact; internal margin attribution alignment | Wave 2A (Finance) |
| `REG-054` | Pin 7 GitHub Actions `uses:` to immutable 40-char SHAs | CI supply-chain hardening; zero runtime impact | Wave 2B (DevOps) |
| `REG-057` | Vercel Hobby 12/12 function cap (remove duplicate `api/vendor/overview.mjs`), standardize `maxDuration`/`bodyParser`, evaluate CSP nonce | Current deployment succeeds (`test:vercel:bundle` 5/5 PASS); needed before adding a 13th function | Wave 2B (Infra) |
| `REG-060` | 596 kB `admin-erp-client` chunk, ineffective `print-engine-panel.tsx` dynamic import, 968 KB hero JPG, 3.9 MB mobile homepage | Performance optimization; zero correctness/security impact | Wave 2B (Perf) |
| `REG-077` | Bulk PDF buffers full NDJSON (`response.text()`), 50 sync `anchor.click()` downloads, raw `window.print()` on vendor statements | Print UX enhancement; PDF generation & geometry verified PASS (`test:print:bulk` 9/9) | Wave 2B (Print UX) |
| `REG-031` | 67/100 relational FKs lack leading indexes | Relational tables are revoked/non-runtime (`0009`); zero runtime impact until relational cutover | Relational Cutover Wave |

#### Deferred P3 Items (15 — Low-Priority Improvement Backlog)
- **Accessibility & i18n (4):** `REG-086` (27 unlabeled `role="region"`), `REG-087` (mouse-only vendor `<tr>` + unbound Smart Order selects), `REG-088` (40+ Bangla-only labels/Suspense fallbacks in EN mode), `REG-009` (`RETURN_FAULT_LABELS` legacy lowercase keys).
- **Dead Code & Hygiene (8):** `REG-089` (unreachable Notification Drawer, unmounted `VendorsHubPanel`), `REG-034` (stale frontend `lib/db/*` copies), `REG-090` (read-only KYC copy, unguarded `sessionStorage`, stale `lotVariantId`), `REG-091` (unclamped ShopCatalog Prev, ProductCard OOS price mismatch, unused `ChartStyle`), `REG-019` (dead `nagad_manual`/`rocket_manual` Zod enum & legacy CSV), `REG-032` (legacy `free_tier_ecommerce_setup.sql`, runbook path, draft FK), `REG-033` (NDJSON `.json` geo files & 6 legacy spellings), `REG-053` (`BE-015a..f` minor backend hardening).
- **Tooling & Dev Dependencies (3):** `REG-056` (unused `api/courier-status-cron.mjs` slot while courier is `503 NOT_INTEGRATED`), `REG-061` (dev-only `glob@7.2.3` via `@lhci/cli`, 0 prod vulns), `REG-062` (knip unused deps/files, 9 circular backend deps, 185 lint warnings).

---

## Section 8 — Production Cutover Sequence (Explicit Approval Gate)

**Stop and obtain explicit operator sign-off before executing any step below:**
1. Staging validation (Sections 4, 5, 6) = **100% PASS**.
2. Fresh encrypted Production backup (`dump-$STAMP.pg.age`) created & age header verified (`Section 4`).
3. Production `0012` → `0013` → `0014` pre-flight check passed (`0` stock invariant violations) and applied cleanly (`Section 5`).
4. Supabase Production Security & Performance Advisors show `0` critical/high issues.
5. GitHub Secrets & Variables (`Section 3`) configured and `backup.yml` + `uptime.yml` verified green.
6. PR `release/ci-recovery-and-phase4-5` → `main` merged after CI green (triggers Vercel Production deployment).
7. Production read-only smoke checks (`Section 6A`), `GET /api/admin/system-health`, and `GET /api/admin/executive` (`Section 6D`) + Historical Reconciliation Worksheet completed and signed off.
8. **Application Rollback (if post-deploy issue occurs):** Promote previous Vercel deployment (`f2af0b7`) in Vercel Dashboard immediately (`vercel rollback` / Instant Rollback) and, only if required, revert `0014` SQL functions using `Section 5D`.
