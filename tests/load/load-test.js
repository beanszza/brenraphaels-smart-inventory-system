import http from "k6/http";
import { sleep } from "k6";
import {
  BASE_URL,
  assertSessionsConfigured,
  authedParams,
  checkAuthedPage,
  checkLoginHandoff,
  fmtMs,
  fmtNum,
  fmtPct,
} from "./config.js";

/**
 * Test A: Load Testing
 *
 * Question: Can the system handle its expected number of users at the same time?
 *
 * Profile:
 *   - Ramp up to 10 Virtual Users over 15s
 *   - Hold 10 Virtual Users for 60s
 *   - Ramp down to 0 over 15s
 *
 * Scenario per iteration (100% read-only GET requests):
 *   1. GET /api/portal/login      (login handoff check, redirects: 0)
 *   2. GET /                      (Main Dashboard)
 *   3. GET /inventory             (Inventory Dashboard)
 *   4. GET /orders-procurement    (Purchase Order Records)
 */

export const options = {
  insecureSkipTLSVerify: true,
  stages: [
    { duration: "15s", target: 10 },
    { duration: "60s", target: 10 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<3000"],
  },
};

export function setup() {
  return assertSessionsConfigured();
}

export default function () {
  // 1. Login handoff initiation (does not follow redirect to external Portal)
  const loginRes = http.get(`${BASE_URL}/api/portal/login`, {
    redirects: 0,
    tags: { endpoint: "login_handoff" },
  });
  checkLoginHandoff(loginRes);
  sleep(0.5);

  // 2. Dashboard
  const dashRes = http.get(`${BASE_URL}/`, authedParams(__VU, { endpoint: "dashboard" }));
  checkAuthedPage(dashRes, "dashboard");
  sleep(0.5);

  // 3. Inventory Dashboard
  const invRes = http.get(`${BASE_URL}/inventory`, authedParams(__VU, { endpoint: "inventory" }));
  checkAuthedPage(invRes, "inventory");
  sleep(0.5);

  // 4. Purchase Orders
  const poRes = http.get(
    `${BASE_URL}/orders-procurement`,
    authedParams(__VU, { endpoint: "purchase_orders" }),
  );
  checkAuthedPage(poRes, "purchase_orders");
  sleep(1);
}

export function handleSummary(data) {
  const duration = data.metrics.http_req_duration?.values || {};
  const reqs = data.metrics.http_reqs?.values || {};
  const failed = data.metrics.http_req_failed?.values || {};
  const vusMax = data.metrics.vus_max?.values?.max ?? 10;

  const summaryTable = [
    "",
    "=== TEST A: LOAD TEST SUMMARY (Copy into TEST_REPORT_SUMMARY.md) ===",
    "| Metric | Result |",
    "| :--- | :--- |",
    `| Virtual Users (Max) | ${vusMax} |`,
    `| Average Response Time | ${fmtMs(duration.avg)} |`,
    `| 95th Percentile (P95) | ${fmtMs(duration["p(95)"])} |`,
    `| Requests per Second | ${fmtNum(reqs.rate)} req/s |`,
    `| Error Rate | ${fmtPct(failed.rate)} |`,
    "====================================================================",
    "",
  ].join("\n");

  return {
    stdout: summaryTable,
    "tests/load/results/load-summary.json": JSON.stringify(data, null, 2),
  };
}
