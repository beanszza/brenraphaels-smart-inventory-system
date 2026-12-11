# Performance Testing Report Summary (`api-sims`)

> **Status:** Ready to populate after running the k6 scripts in `tests/load/`.
> Follow `tests/load/README.md` to run each test, then paste the printed summary tables and HTML report findings into the sections below.

## Test Environment

| Property | Value |
| :--- | :--- |
| **Application** | `api-sims` (Next.js 16 App Router + Prisma + PostgreSQL) |
| **Target URL** | `https://localhost:3003` *(Local Production Build via `local-https-proxy.mjs`)* |
| **Testing Tool** | Grafana k6 (Open Source) |
| **Test Type** | 100% Read-Only HTTP `GET` (Zero database mutations) |
| **Test Accounts Used** | `___` session cookie(s) rotated across Virtual Users |
| **Date Executed** | `YYYY-MM-DD` |

---

## A. Load Testing

### Objective
Answer the question: **Can the system handle its expected number of users at the same time?**

### What Happens During This Test (`tests/load/load-test.js`)
1. k6 ramps up from `0` to **10 simultaneous Virtual Users (VUs)** over `15s`, holds **10 VUs** steady for `60s`, and ramps down over `15s`.
2. Each VU continuously executes a realistic read-only user flow:
   - Initiates login handoff (`GET /api/portal/login`, verifying HTTP `307` + PKCE `ims_handoff` cookie without spamming the external Portal).
   - Loads the **Main Dashboard** (`GET /`).
   - Loads the **Inventory Dashboard** (`GET /inventory`, exercising `requireModule`, inventory balances, lots, categories, and write-offs queries).
   - Loads **Purchase Order Records** (`GET /orders-procurement`, exercising `requireModule` + `loadProcurementScreen()`).
3. Every response is checked for HTTP `200 OK` and verified **not** to have redirected to `/signing-in`, `/no-access`, or `/unavailable`.

### Results

| Metric | Meaning | Observed Result |
| :--- | :--- | :--- |
| **Virtual Users** | Number of simulated concurrent users | `10` |
| **Average Response Time** | Average time taken to respond | `___ ms` |
| **95th Percentile (P95)** | Response time within which 95% of requests finish | `___ ms` |
| **Requests per Second** | Number of requests processed per second | `___ req/s` |
| **Error Rate** | Percentage of failed requests | `___ %` |

- **HTML Report File:** `tests/load/results/load-report.html`
- **Raw JSON Summary:** `tests/load/results/load-summary.json`

### Interpretation / Verdict
- **Pass / Fail:** `___`
- **Notes:** *(e.g., Under 10 concurrent users, the system maintained an average response time of ___ ms with ___% errors, confirming it handles expected normal traffic smoothly.)*

---

## B. Stress Testing

### Objective
Answer the question: **At what point does the system struggle or fail?**

### What Happens During This Test (`tests/load/stress-test.js`)
1. k6 gradually increases concurrent load across **four stepped tiers**:
   - **Tier 1:** `10` VUs (`10s` ramp + `45s` hold)
   - **Tier 2:** `25` VUs (`10s` ramp + `45s` hold)
   - **Tier 3:** `50` VUs (`10s` ramp + `45s` hold)
   - **Tier 4:** `100` VUs (`10s` ramp + `45s` hold, then `15s` cooldown)
2. Each VU repeatedly loads `/`, `/inventory`, and `/orders-procurement` using authenticated `ims_session` cookies.
3. Custom per-tier metrics track **Average Response Time**, **P95 Response Time**, and **Error Rate** independently for each VU level so you can pinpoint the exact breaking point (e.g., PostgreSQL connection pool saturation, CPU saturation, or external Portal validation throttling).

### Results

| Virtual Users | Average Response Time | P95 Response Time | Error Rate |
| :--- | :--- | :--- | :--- |
| **10** | `___ ms` | `___ ms` | `___ %` |
| **25** | `___ ms` | `___ ms` | `___ %` |
| **50** | `___ ms` | `___ ms` | `___ %` |
| **100** | `___ ms` | `___ ms` | `___ %` |

- **HTML Report File:** `tests/load/results/stress-report.html`
- **Raw JSON Summary:** `tests/load/results/stress-summary.json`

### Interpretation / Verdict
- **Observed Capacity Limit:** `___ VUs`
- **Primary Bottleneck Observed:** *(e.g., Response times rose sharply above ___ VUs / errors began at ___ VUs due to DB connection pool limits or Portal validation timeouts.)*

---

## C. Spike Testing

### Objective
Answer the question: **How does the system react to a sudden increase in users, and does it recover afterward?**

### What Happens During This Test (`tests/load/spike-test.js`)
1. **Phase 1 — Before Spike (`0s–30s`):** Holds a steady baseline of **5 VUs** to establish normal response time.
2. **Phase 2 — During Spike (`30s–70s`):** Suddenly jumps from **5 VUs to 50 VUs** in `5s`, holds **50 VUs** for `30s`, then drops back to **5 VUs** in `5s`.
3. **Phase 3 — After Spike / Recovery (`70s–130s`):** Holds **5 VUs** for `60s` so you can verify whether response times and error rates return to their pre-spike baseline and measure how long recovery takes.

### Results

| Metric | Observed Result |
| :--- | :--- |
| **Response Time Before Spike (5 VUs avg / P95)** | `___ ms` / `___ ms` |
| **Response Time During Spike (50 VUs avg / P95)** | `___ ms` / `___ ms` |
| **Error Rate During Spike** | `___ %` |
| **Response Time After Spike (5 VUs avg / P95)** | `___ ms` / `___ ms` |
| **Recovery Time After Spike** *(from `spike-report.html` timeline after `t=70s`)* | `___ seconds` |

- **HTML Report File:** `tests/load/results/spike-report.html`
- **Raw JSON Summary:** `tests/load/results/spike-summary.json`

### Interpretation / Verdict
- **Remained Responsive During Spike?** `Yes / Partially / No`
- **Recovered Cleanly After Spike?** `Yes / No`
- **Notes:** *(e.g., Latency increased from ___ ms to ___ ms during the 10x user surge with ___% errors, and returned to normal baseline within ___ seconds once traffic dropped back to 5 VUs.)*

---

## Overall Summary & Recommendations

| Test | Peak VUs | Key Finding | Status |
| :--- | :--- | :--- | :--- |
| **A. Load Testing** | 10 | `___` | `Pass / Fail` |
| **B. Stress Testing** | 100 | `___` | `Completed` |
| **C. Spike Testing** | 5 → 50 → 5 | `___` | `Pass / Fail` |

### Actionable Next Steps (Fill After Testing)
- If **Stress/Spike errors** show redirects to `/unavailable`, consider adding short-TTL caching (e.g., 15–30s) for Portal module validation in `lib/portal/access.ts`.
- If **PostgreSQL timeouts** occur at 50–100 VUs, review Prisma connection pool settings (`connection_limit`) and consider database indexes or PgBouncer/pooled connections.
