# 01 — Audit Toolchain & Security Scanners

> Updated: 2026-11-30. All npm packages installed strictly from official npm registry; native binaries installed via official `winget` sources.

## 1. Installed & Available Tools (`[EXECUTED]`)

| Category | Tool | Version / Source | How to Run |
| --- | --- | --- | --- |
| Static Analysis & Security/A11y Lint | `eslint` + `typescript-eslint` + `eslint-plugin-security` + `eslint-plugin-jsx-a11y` + `@eslint/js` | `eslint ^10.15.0`, `eslint-plugin-security ^4.2.1`, `eslint-plugin-jsx-a11y ^6.10.2` (root `eslint.config.mjs`) | `npm run audit:eslint` |
| Type Safety | TypeScript (`tsc --build`, workspace `typecheck`) | `typescript ~5.9.3` | `npm run typecheck` |
| Dependency & Supply Chain Audit | `OSV-Scanner` (`winget` `Google.OSVScanner`) + `pnpm audit` | `osv-scanner 2.7.1` (`osv-scalibr 0.5.3`), `pnpm 12.23.0` | `osv-scanner --lockfile=pnpm-lock.yaml` / `pnpm audit` |
| Secret Scanning | `Gitleaks` (`winget` `Gitleaks.Gitleaks`) | `gitleaks 8.30.1` (uses `.gitleaks.toml`) | `gitleaks detect --source="." --verbose` / `gitleaks git --verbose` |
| Real Browser & Responsive QA | Playwright Chromium, Firefox & WebKit | `playwright ^1.65.0` (`chromium 159.0.8154.6`, `firefox 159.0`, `webkit 27.2`) | `npm run test:home:browser` / Playwright audit scripts |
| Accessibility Scanner | `@axe-core/playwright` (WCAG 2.0/2.1 A + AA) | `@axe-core/playwright ^4.14.0` | Used in Playwright browser audit scripts |
| API & Contract Regression | Node built-in `node:test` + live HTTP probes | Node `v26.13.1` (`nvm` also has `v22.20.0` matching CI) | `npm run test:payments --workspace=@workspace/scripts` / API scripts |
| Domain & RBAC Security Suites | `tsx --test` isolated fixtures | `@workspace/scripts` | `npm run test:domain --workspace=@workspace/scripts`, `npm run test:security --workspace=@workspace/scripts` |
| Dead Code & Dependency Graph | `knip` & `madge` | Installed via `npx` / `@workspace/scripts` workflow | `npx --yes knip` / `npx --yes madge --circular --extensions ts,tsx artifacts/panchabindu/src artifacts/api-server/src` |

## 2. Blocked External Tools (Not Installed on Host)

The following Docker-based external tools are not present on this Windows host because Docker is not installed (`[BLOCKED]`). Run them in an environment with Docker Engine if needed:

| Tool | Purpose | Exact Local Command |
| --- | --- | --- |
| OWASP ZAP Baseline | Dynamic Web App Security Scan (DAST) | `docker run --rm -t --network host ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t http://127.0.0.1:3000 -r zap-home-report.html` |
| Semgrep | Deep SAST (OWASP Top 10 + TypeScript/Express/React rules) | `docker run --rm -v "$PWD:/src" semgrep/semgrep semgrep --config p/owasp-top-ten --config p/typescript --config p/react --config p/express /src` |
| testssl.sh | TLS cipher/protocol scan against staging HTTPS endpoint | `docker run --rm -ti drwetter/testssl.sh https://<staging-domain>` |
