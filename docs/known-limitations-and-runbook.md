# Known Limitations & Operations Runbook (`api-sims`)

This document records the intentional architectural boundaries, known limitations, and operational procedures for **api-sims** (Bren Raphael's Inventory Management System).

---

## 1. Known Limitations & Planned Post-Defense Work

| Area | Current Behavior | Why It Is Accepted for Defense | Post-Defense Improvement |
|---|---|---|---|
| **Audit Event Delivery** | Shop stock movements use a durable `ShopStockAuditOutbox` table; other modules emit audit events best-effort after DB commit (3s–5s timeout, logged on failure). | Core inventory mutations must not fail if the external Audit Gateway is temporarily unreachable. | Extend the outbox table + scheduled drain worker to all 7 modules. |
| **External API Rate Limiting** | No in-memory rate limiter in Next.js serverless routes; AI Advisor enforces a per-user daily DB quota (`AiAdvisorUsage`) and AI refresh enforces a 15-minute cooldown. | In-memory counters reset across serverless cold starts and instances; rotating integration keys requires cross-team coordination with POS and Shop teams. | Configure Vercel WAF rate-limit rules on `/api/pos/*`, `/api/scms/*`, and `/api/shop/*`; standardize POS keys to >=32 chars per integration. |
| **Content-Security-Policy (CSP)** | Deployed as `Content-Security-Policy-Report-Only` alongside enforced `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security`. | Strict CSP can block Next.js inline hydration scripts or chart styles without nonce plumbing. | Review CSP reports in production, adopt nonce-based CSP, and switch header to enforcing mode. |
| **Runtime Schema Ensure Helpers** | Additive `CREATE TABLE / ALTER TABLE IF NOT EXISTS` helpers remain for backward compatibility with older databases, guarded to execute at most once per instance (`finally { checked = true }`). | Consolidating into a single baseline Prisma migration carries high migration risk right before defense. | Baseline all tables into Prisma migrations, remove runtime DDL helpers, and run the app with a least-privilege non-DDL Postgres role. |
| **Role Derivation Fallback** | Server-side role checks (`lib/auth-roles.ts`) honor structured Portal `staff.role` claims first, with exact allowlisted staff IDs (`2026-ADMIN-001`, `2026-JP-008`, `2026-VM-007`, `2026-BD-009`) as fallback. Broad substring matching and personal names/emails have been removed. | Portal does not yet emit role claims for every legacy account. | Migrate 100% of role assignments to Portal claims and remove static ID fallbacks. |
| **Framework Minor Upgrade (`next`)** | Runs `next@16.2.6` with non-breaking `npm audit fix` applied. | Upgrading `next` to `16.5.1` is a minor jump outside the lockfile range and risks regressions before defense. | Upgrade `next` after defense and run full E2E regression. |
| **E2E Snapshots in CI** | Vitest unit/integration tests + `tsc --noEmit` + `next build` run in GitHub Actions; Playwright visual snapshots are Windows-only. | Cross-OS font rendering causes visual diff noise on Linux CI runners. | Generate Linux Playwright baseline snapshots in Docker for CI. |

---

## 2. Stock Integrity & Reconciliation

To prove the core inventory invariant (**sum of lot quantities = inventory balances = ledger, with zero negatives and zero over-reservations**), run:

```bash
psql "$DATABASE_URL" -f scripts/reconcile-stock.sql
```

All 5 queries in `scripts/reconcile-stock.sql` should return **0 rows** (or only documented cycle-count variances).

---

## 3. Health Monitoring & Dependency Behavior

- **Health Endpoint**: `GET /api/health` (public, `Cache-Control: no-store`). Pings PostgreSQL (`SELECT 1`) and returns `200 { ok: true, db: "up" }` or `503 { ok: false, db: "down" }`.
- **Portal Outage**: Fails closed — pages redirect to `/unavailable`, API routes return `503`.
- **AI Provider Outage**: Falls back deterministically to the local rules engine (20s per-provider timeout).
- **POS / File Storage Slowness**: Bounded by `AbortSignal.timeout` (12s × 2 attempts for POS; 30s for object storage PUTs) so Server Actions do not hit Vercel 504 timeouts.

---

## 4. Backup, Restore & Database Operations

- **Database Host**: Neon PostgreSQL.
- **Backups / Point-in-Time Recovery (PITR)**: Neon maintains automatic WAL history for PITR. Before any major schema change or bulk data operation, create a Neon branch snapshot from the Neon Console.
- **Connection Pooling**: In production, set `DATABASE_URL` to the Neon pooled connection string (`-pooler` hostname with `?sslmode=require&connection_limit=5` for serverless functions). Run `prisma migrate deploy` using the direct (non-pooled) Neon connection string.

---

## 5. Secret Ownership & Key Rotation

| Secret | Purpose | Owner | Rotation Procedure |
|---|---|---|---|
| `DATABASE_URL` | PostgreSQL connection | IMS Lead / DBA | Rotate password in Neon Console → update Vercel Environment Variables → redeploy. |
| `PORTAL_SYSTEM_SECRET` | IMS ↔ Portal SSO validation | Portal Admin + IMS Lead | Coordinate new secret in Portal → update `PORTAL_SYSTEM_SECRET` in Vercel → redeploy. |
| `CRON_SECRET` | Authenticates `/api/inventory/low-stock-digest/cron` & `/api/ai-insights/cron` (min 32 chars) | IMS Lead | Generate 32+ byte hex secret → update Vercel env var → redeploy. |
| `IMS_SHOP_API_KEY` | Shop / E-Commerce stock integration (min 32 chars) | IMS Lead + Shop Lead | Generate new 32+ char key → update both Vercel projects simultaneously. |
| `POS_API_KEY` / `SCMS_API_KEY` | POS ↔ IMS sync & branch stock requests | IMS Lead + POS Lead | Rotate any previously committed development keys immediately in Vercel & POS environment config. |
| `IMS_GATEWAY_CALLER_KEY` | Audit, Notification & File Gateways | Platform / Gateway Lead | Request new key from Gateway Admin → update Vercel env var. |
| `GROQ_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` | AI Insights LLM providers | IMS Lead | Revoke old key in provider console → issue new key → update Vercel env var. |

> **Production Checklist**: Ensure `NODE_TLS_REJECT_UNAUTHORIZED` is **never** set in Vercel Production, and `IMS_DEV_BYPASS` is never set (hardcoded to throw unless `NODE_ENV === "development"` on `localhost`).
