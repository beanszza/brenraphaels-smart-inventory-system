# `api-sims` Performance Testing Guide (k6)

This folder contains three **100% read-only (`GET`)** Grafana k6 performance test scripts tailored to `api-sims`:

- `load-test.js` — **Test A: Load Testing** (10 VUs across Login handoff, Dashboard, Inventory, Purchase Orders)
- `stress-test.js` — **Test B: Stress Testing** (Stepped `10 → 25 → 50 → 100` VUs with per-tier breakdown)
- `spike-test.js` — **Test C: Spike Testing** (`5 → 50 → 5` VUs to measure spike impact and recovery time)
- `local-https-proxy.mjs` — Local HTTPS wrapper for `next start` so you can run a real production build locally with **zero Vercel quota usage**
- `TEST_REPORT_SUMMARY.md` — Structured report document explaining each test and holding your recorded results

---

## Step 1: Install k6 (Windows)

Open PowerShell and run:

```powershell
winget install k6 --source winget
```

Close and reopen PowerShell, then verify:

```powershell
k6 version
```

---

## Step 2: Start a Local Production Build (Safest — Zero Vercel Impact)

Run these from `c:\Users\11\Desktop\R3B2P\api-sims`:

1. **Build the app once:**
   ```powershell
   npm run build
   ```
2. **Terminal 1 — Start Next.js production server on port 3004:**
   ```powershell
   $env:IMS_APP_URL="https://localhost:3003"
   npx next start -p 3004
   ```
3. **Terminal 2 — Start the local HTTPS proxy on `https://localhost:3003`:**
   ```powershell
   node tests/load/local-https-proxy.mjs
   ```

> **Note:** Do not load-test `npm run dev` (`next dev`), because dev mode compiles routes on demand and produces artificially slow numbers.

---

## Step 3: Get Your `ims_session` Cookie(s)

1. Open `https://localhost:3003` in your browser and sign in normally.
2. Open DevTools (`F12`) → **Application** → **Cookies** → `https://localhost:3003`.
3. Copy the **Value** of the `ims_session` cookie.
4. *(Optional)* If you want to rotate across your 4 accounts, repeat for up to 4 accounts and join them with commas.

In **Terminal 3** (where you will run k6), set your environment variables:

```powershell
# Single account:
$env:IMS_SESSION="paste-your-ims_session-value-here"

# OR 2 to 4 accounts (comma-separated, rotated across VUs):
# $env:IMS_SESSIONS="cookie1,cookie2,cookie3,cookie4"

$env:BASE_URL="https://localhost:3003"
```

---

## Step 4: Run a Quick 5-Second Smoke Check First

Before running the full suite, confirm your cookie works with 1 VU:

```powershell
k6 run --vus 1 --duration 5s tests/load/load-test.js
```

Look for `100%` passing checks (no redirects to `/signing-in` or `/unavailable`).

---

## Step 5: Run All 3 Tests (with Live Dashboard + HTML Report Export)

### Test A — Load Testing (10 VUs)
```powershell
$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_EXPORT="tests/load/results/load-report.html"
k6 run tests/load/load-test.js
```

### Test B — Stress Testing (10 → 25 → 50 → 100 VUs)
```powershell
$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_EXPORT="tests/load/results/stress-report.html"
k6 run tests/load/stress-test.js
```

### Test C — Spike Testing (5 → 50 → 5 VUs)
```powershell
$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_EXPORT="tests/load/results/spike-report.html"
k6 run tests/load/spike-test.js
```

---

## Step 6: Record Results in `TEST_REPORT_SUMMARY.md`

After each test finishes:
1. Copy the printed Markdown table from your terminal directly into `tests/load/TEST_REPORT_SUMMARY.md`.
2. Open the generated HTML reports in `tests/load/results/` (`load-report.html`, `stress-report.html`, `spike-report.html`) in your browser to inspect graphs and capture screenshots.
3. For **Spike Testing**, look at the `spike-report.html` response time chart after `t = 70s` (when VUs drop from 50 back to 5) to see how many seconds it took to return to the pre-spike average (**Recovery Time**).

---

## Optional: Running Against Vercel Staging/Production
- If you want to test `https://br-sims.vercel.app`, set `$env:BASE_URL="https://br-sims.vercel.app"` and use an `ims_session` cookie copied from `https://br-sims.vercel.app`.
- **Safety advice:** Only run **Test A (Load Test, 10 VUs)** against Vercel. Keep **Test B (up to 100 VUs)** and **Test C (50 VU spike)** on your local production build so you don't hit Vercel quotas or disrupt live users.
