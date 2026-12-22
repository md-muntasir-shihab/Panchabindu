# 01 — Audit Toolchain & Security Scanners

> **Live Host Verification — 2026-12-22 (`audit/admin-panel-full-2026-12-22` @ `7c7f273`, Windows PowerShell 5.1):** `node v26.13.1` (engine warn vs `engines.node: "22.x"`; `nvm 1.2.2` has `22.20.0`), `pnpm 10.34.9`, `python 3.12.10` (no `.venv`), `git 2.56.1`, `gitleaks 8.30.1` (`audit:gitleaks:tree` exit `0`, 0 leaks), `osv-scanner 2.7.1` (`audit:osv` exit `0`, `1,064` pkgs / 0 issues), `eslint 10.16.0` (0 errors / 189 warnings), `typescript 5.9.3`, `knip 6.50.0`, `madge 8.0.0`, `@lhci/cli 0.16.1`, `@electric-sql/pglite 0.3.16` (PostgreSQL 17.5 WASM in-memory), `playwright 1.65.2` (Chromium `1255`, Firefox `1572`, WebKit `2388` binaries verified on disk) + `@axe-core/playwright 4.14.1`. **Blocked/Missing on this host:** `docker`, `wsl` distros (0 installed), `semgrep`, `schemathesis`, `gh`, `vercel`, `supabase` CLIs, and all 58 `.env.example` secrets (`0/58` set in host env; local tests run on isolated JSON/PGlite fixtures).

> Current 2026-12-09 workspace: Node 22.22.3; pnpm 10.34.9 used with the frozen repository lockfile after user approval; print browser suite blocked because its Chromium executable is absent. Local tests use disposable fixtures, not production. Prior machine-specific availability below is historical.

> Updated: 2026-12-01 (Milestone M1 Baseline on `audit/4-screens-2026-12-01`). All npm packages installed strictly from official npm registry (`pnpm add -Dw --save-exact`); native binaries installed via official `winget` sources; Python SAST/API tools installed in isolated local `.venv` from PyPI.

## 1. Installed & Available Tools (`[EXECUTED]`)

| Category | Tool | Version / Source | How to Run |
| --- | --- | --- | --- |
| Static Analysis & Security/A11y Lint | `eslint` + `typescript-eslint` + `eslint-plugin-security` + `eslint-plugin-jsx-a11y` + `@eslint/js` | `eslint ^10.15.0`, `eslint-plugin-security ^4.2.1`, `eslint-plugin-jsx-a11y ^6.10.2` (root `eslint.config.mjs`) | `npm run audit:eslint`, `audit:eslint:orders`, `audit:eslint:print`, `audit:eslint:catalog`, `audit:eslint:courier` |
| Type Safety | TypeScript (`tsc --build`, workspace `typecheck`) | `typescript ~5.9.3` | `npm run typecheck` |
| Dependency & Supply Chain Audit | `OSV-Scanner` (`winget` `Google.OSVScanner`) + `pnpm audit` | `osv-scanner 2.7.1` (`osv-scalibr 0.5.3`), `pnpm 12.23.0` | `npm run audit:osv` (`osv-scanner --lockfile=pnpm-lock.yaml`) / `pnpm audit` |
| Secret Scanning | `Gitleaks` (`winget` `Gitleaks.Gitleaks`) | `gitleaks 8.30.1` (uses `.gitleaks.toml`) | `npm run audit:gitleaks` / `gitleaks detect --source="." --no-banner --redact` |
| Real Browser & Responsive QA | Playwright Chromium, Firefox & WebKit | `playwright ^1.65.1` (`chromium-1255`, `firefox-1572`, `webkit-2388`) | `npm run test:orders:browser`, `npm run test:print:browser`, etc. |
| Accessibility Scanner | `@axe-core/playwright` (WCAG 2.0/2.1 A + AA) | `@axe-core/playwright ^4.14.0` | Used in Playwright browser audit scripts |
| Performance & Web Vitals | `@lhci/cli` (Lighthouse CI + local Google Chrome) | `@lhci/cli 0.16.1` (pinned root `devDependencies`) | `npm run audit:lhci -- --url=http://127.0.0.1:3100/admin` / `npx lhci --version` |
| Dead Code & Dependency Graph | `knip` & `madge` | `knip 6.49.0`, `madge 8.0.0` (pinned root `devDependencies`, root `knip.json`) | `npm run audit:knip` / `npm run audit:madge` |
| Deep SAST (Native Windows `.venv`) | `semgrep` CE (Python `3.12.10` isolated `.venv`) | `semgrep 1.187.0` (`.venv\Scripts\semgrep.exe`) | `.\.venv\Scripts\semgrep.exe --metrics=off --config p/typescript --config p/react --config p/owasp-top-ten <paths>` |
| OpenAPI Fuzzing (Native `.venv`) | `schemathesis` (Python `3.12.10` isolated `.venv`) | `schemathesis 4.34.4` (`.venv\Scripts\schemathesis.exe`) | `.\.venv\Scripts\schemathesis.exe run lib/api-spec/openapi.yaml --url http://127.0.0.1:3100/api` (note: `openapi.yaml` covers `/page-data` and `/healthz` only `[TRACED]`; admin/print routes covered by Node `node:test` / abuse suites) |
| API & Contract Regression | Node built-in `node:test` + live HTTP probes | Node `v26.13.1` (`nvm` also has `v22.20.0` matching CI `"engines": "22.x"`) | `npm run test:orders:api`, `npm run test:print:api`, `npm run test:payments` |
| Domain & RBAC Security Suites | `tsx --test` isolated fixtures | `@workspace/scripts` (`tsx ^4.21.0`) | `npm run test:domain --workspace=@workspace/scripts`, `npm run test:security --workspace=@workspace/scripts`, `npm run test:admin:abuse` |

### Root `package.json` Audit Scripts Added in M1 (`2026-12-01`) `[EXECUTED]`
- `audit:eslint:courier` — ESLint security/a11y/TS check on Courier 360 UI, `courier-receivables.ts`, `courier-bulk-csv-panel.tsx`, `bulk-csv-exporter.ts` (FE+BE), `tracking-urls.ts` (FE+BE), `phase5-courier-notification-engine.ts` (FE+BE), `webhooks/courier/route.ts`, and `cron/courier-status/route.ts`.
- `audit:eslint:vendor` — ESLint security/a11y/TS check across all 20 Vendor Portal frontend & `/api/vendor/*` route files (`2026-12-05`).
- `test:vendors:browser` — Self-contained strict-auth Playwright audit on `/vendor` across 9 viewports, Chromium/Firefox/WebKit, Axe WCAG 2.1 AA, and live functional flows (`2026-12-05`).
- `audit:knip` — `knip` (uses root `knip.json`).
- `audit:madge` — `madge --circular --extensions ts,tsx artifacts/panchabindu/src artifacts/api-server/src artifacts/api-server/imported`.
- `audit:gitleaks` — `gitleaks git --config=.gitleaks.toml --log-opts="main..HEAD" --no-banner`.
- `audit:osv` — `osv-scanner --lockfile=pnpm-lock.yaml`.
- `audit:lhci` — `lhci collect`.

## 1B. M1 Global Baseline Scan Results — 2026-12-01 (`[EXECUTED]`)

| Check / Command | Exit Code | Verified Summary |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | `0` | Scope: all 9 workspace projects; lockfile up to date and passes supply-chain policies. |
| `npm run typecheck` | `0` | All 4 targets pass (`typecheck:libs`, `@workspace/api-server`, `@workspace/panchabindu`, `@workspace/scripts`). |
| `npm run audit:eslint` | `0` | 0 errors, 0 warnings. |
| `npm run audit:eslint:orders` | `0` | 0 errors, 0 warnings. |
| `npm run audit:eslint:print` | `0` | 0 errors, 0 warnings. |
| `npm run audit:eslint:catalog` | `0` | 0 errors, 0 warnings. |
| `npm run audit:eslint:courier` | `0` | 0 errors, 0 warnings across all 12 Courier 360 / webhook / cron files. |
| `npm run audit:gitleaks` | `0` | `1 commits scanned` (`main..HEAD` with `.gitleaks.toml`), `no leaks found`. |
| `gitleaks detect --source="." --no-banner --redact` | `1` | `269 commits scanned` (~57.86 MB); `146` historical/source hits. |
| `gitleaks detect --source="." --no-git --no-banner --redact` | `1` | Working tree scan (~210.25 MB); `82` hits total (`14` in source on `ONBOARDING` `key: 'q...'` literals in `phase4b-service.ts` FE/BE, `vendors-hub-panel.tsx`, `courier-and-escrow-panel.tsx` verified via `--config=.gitleaks.toml` on `artifacts/*/src` [`10` FE + `4` BE]; remainder inside gitignored `.next/`, `.data/`, `dist/`, `.venv/`). |
| `npm run audit:osv` (`osv-scanner --lockfile=pnpm-lock.yaml`) | `1` | Scanned `1053` packages; `1 Critical` (`CVSS 9.2`): `cross-spawn@7.0.6` (`https://osv.dev/GHSA-ghv9-86vm-4v8m`, fixed in `7.1.0`). |
| `pnpm audit` (`pnpm why cross-spawn`) | `1` | `1 critical` (`cross-spawn >=7.0.0 <7.1.0`, `15 paths`). `pnpm why cross-spawn` confirms devDependencies-only (`eslint@10.15.0` chain and `@workspace/api-spec` `orval@8.48.0 > execa@9.6.1`); `0` production dependency vulnerabilities. |
| `npm run audit:madge` | `1` | Processed `346` files (`133` warnings); `19 circular dependencies` across `api-server/imported/src/lib/*`, `panchabindu/src/lib/*`, and `panchabindu/src/components/admin/*`. |
| `npx madge --circular --extensions ts,tsx artifacts/panchabindu/src artifacts/api-server/src` | `1` | Processed `268` files (`127` warnings); `17 circular dependencies`. |
| `npm run audit:knip` | `1` | `0` config errors, `0` config hints; `Unused files (9)` (client-side lib mirrors, `use-toast.ts`, `supabase/client.ts`), `Unused dependencies (6)`, `Unused devDependencies (41)`, `Unlisted dependencies (6)`, `Unused exports (274)` (genuinely surfaces `VendorEscrowAndReturnPanel` at `artifacts/panchabindu/src/components/admin/courier-and-escrow-panel.tsx:379:17`), `Unused exported types (179)` (`VendorEscrowAndReturnPanelProps` at line `359:18`), `Duplicate exports (13)`. |
| `npx lhci --version` | `0` | `0.16.1`. |
| `.\.venv\Scripts\semgrep.exe --version` & smoke scan | `0` | `1.187.0`; `semgrep --metrics=off --config p/typescript artifacts/panchabindu/src/lib/money.ts` ran `74` rules, `0` findings. |
| `.\.venv\Scripts\schemathesis.exe --version` | `0` | `4.34.4`. |

## 1C. Accepted Dependency Risk — 2026-12-14

| Advisory | Package | State | Decision |
| --- | --- | --- | --- |
| GHSA-c6wh-w8c3-cv3g (glob absolute `ignore` bypass when `root`/`cwd` contains braces) | `glob@7.2.3` (transitive, dev-only) | In the affected range (`<=14.0.5`) | Accepted. Path: `@lhci/cli` → `chrome-launcher@0.13.4` → `rimraf@3.0.2` → `glob@7`. `rimraf@3` is the only consumer and needs `glob@^7`; an override to v10+ breaks its API. The exploit needs a brace-containing `root` plus an absolute ignore pattern, and neither occurs in this tree. No runtime path. Revisit with a `@lhci/cli` upgrade that drops `rimraf@3`. |
| GHSA-ghv9-86vm-4v8m / GHSA-m6qr-m48x-3xhh (cross-spawn command injection) | `cross-spawn@7.1.2` | Fixed versions are 7.1.0 / 6.0.7 | Closed. The workspace override `cross-spawn@^7: ^7.1.1` leaves exactly one version in the lockfile. The 2026-12-01 baseline record of `cross-spawn@7.0.6` is historical. |
| `glob@14.0.6` | direct dependency | Patched version of the advisory above | Clean. |

## 2. Blocked External Tools (Not Installed on Host)

The following Docker-based external tools remain `[BLOCKED]` on this Windows host because Docker Engine is not installed (`where.exe docker` failed, `wsl -l -q` reports no installed distributions `[EXECUTED]`). Run them in an environment with Docker Desktop / Docker Engine if needed:

| Tool | Purpose | Exact Local Command |
| --- | --- | --- |
| OWASP ZAP Baseline | Dynamic Web App Security Scan (DAST) | `winget install Docker.DockerDesktop` then `docker run --rm -t --network host ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t http://127.0.0.1:3100 -r zap-baseline-report.html` |
| testssl.sh | TLS cipher/protocol scan against staging HTTPS endpoint | `docker run --rm -ti drwetter/testssl.sh https://<staging-domain>` |
