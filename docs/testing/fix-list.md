# IMS testing fix list

Findings from the A.8 testing run on 2026-11-30. Full report: [a8-testing-and-qa-report.md](a8-testing-and-qa-report.md).
Tick items off as they are fixed, then re-run the matching check and update the report tables.

## 1. Security

- [ ] **Rotate the POS API keys.** Commit `fix(pos): remove hardcoded POS API keys` (2026-11-30) removed them from the code, but they are still in git history. Ask the POS team for new keys and put them only in `.env` / hosting secrets.
- [ ] **Upgrade Next.js (critical advisory).** Currently `next@16.2.6`.
  ```powershell
  npm audit                 # see the advisory and the fixed version
  npm install next@latest   # or the patch version npm audit names
  npm audit fix             # fixes the remaining 14 (postcss, sharp, zod, jszip, typescript-eslint, ...)
  npx vitest run            # must stay 0 failed
  npm run build
  ```
  Then update Table A.8.15 in the report with the new `npm audit` counts.

| Severity | Count on 2026-11-30 | Packages |
| --- | --- | --- |
| Critical | 1 | next (direct) |
| High | 3 | postcss, sharp, zod |
| Moderate | 10 | @typescript-eslint/* (6), js-xlsx, jszip, minimatch, webcharts (direct) |
| Low | 1 | dompurify |

## 2. Performance (k6, run 2026-11-23)

Target in the scripts: P95 < 3 s and errors < 5%. Load test **failed the P95 target** (18.5 s at 10 users). Stress test: 9% errors at 25 users, 49% at 50, 99.5% at 100.

- [ ] Cache the Portal module-permission check for 15–30 s instead of calling the Portal on every request — [lib/portal/access.ts](../../lib/portal/access.ts). Keep the "revoked module is denied on the next request" tests passing (`portal-access`, `sidebar-access`) or adjust them on purpose.
- [ ] Use a pooled database connection (Neon pooled URL) and set a Prisma `connection_limit`.
- [ ] Add indexes for the queries behind `/inventory` and `/orders-procurement`.
- [ ] Re-run all three k6 tests against the **deployed** site (not localhost), then update Tables A.8.11–A.8.13:
  ```powershell
  k6 run tests/load/load-test.js
  k6 run tests/load/stress-test.js
  k6 run tests/load/spike-test.js
  ```
  See [tests/load/README.md](../../tests/load/README.md). Never paste the `ims_session` cookie value into reports or screenshots.

## 3. Tests not executed (45 tests in 6 files)

These need a local PostgreSQL install (`pg_config` must be on PATH); they are not failures.

- [ ] Install PostgreSQL, then run from **PowerShell** (not Git Bash):
  ```powershell
  npx vitest run tests/shop-stock.test.ts tests/shop-inventory.test.ts tests/stock-events.test.ts tests/storefront-catalog-reconcile.test.ts tests/shop-products.test.ts tests/stock-http-verifier.test.ts
  ```
- [ ] Update Tables A.8.5–A.8.7 in the report with the new numbers.

## 4. Documentation to finish

- [ ] Replace the placeholder requirement IDs (FR-01 … FR-10, NFR-01) in Table A.8.3 with the IDs from Chapter 3.
- [ ] Add a screenshot of the final `npx vitest run` summary as Figure A.8.2.
- [ ] Attach the k6 HTML reports from [tests/load/results/](../../tests/load/results/) as appendices.

## Baseline on 2026-11-30 (for comparison after fixes)

| Check | Result |
| --- | --- |
| `npx vitest run` | 68 files: 62 passed, 6 not run (PostgreSQL); 1,817 passed, 0 failed, 45 skipped; 26.4 s |
| `npm audit` | 15 vulnerabilities (1 critical, 3 high, 10 moderate, 1 low), 704 packages |
| k6 load (10 VUs) | avg 8.3 s, P95 18.5 s, 0% errors |
| k6 stress | 10 VUs 0% · 25 VUs 9.2% · 50 VUs 49.1% · 100 VUs 99.5% errors |
| k6 spike (5→50→5) | during spike 1.0% errors; recovered to baseline |
