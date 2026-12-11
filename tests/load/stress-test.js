import http from "k6/http";
import { sleep } from "k6";
import { Trend, Rate } from "k6/metrics";
import {
  BASE_URL,
  assertSessionsConfigured,
  authedParams,
  checkAuthedPage,
  fmtMs,
  fmtPct,
} from "./config.js";

/**
 * Test B: Stress Testing
 *
 * Question: At what point does the system struggle or fail?
 *
 * Profile (gradually stepping up VUs):
 *   - Tier 10:  10 VUs  (10s ramp + 45s hold)
 *   - Tier 25:  25 VUs  (10s ramp + 45s hold)
 *   - Tier 50:  50 VUs  (10s ramp + 45s hold)
 *   - Tier 100: 100 VUs (10s ramp + 45s hold)
 *   - Cooldown: 0 VUs   (15s)
 *
 * Uses per-tier custom metrics so you get an exact table for 10, 25, 50, and 100 VUs.
 * Recommended target: Local production build (https://localhost:3003) via local-https-proxy.mjs.
 */

const tier10Duration = new Trend("tier_10_duration", true);
const tier25Duration = new Trend("tier_25_duration", true);
const tier50Duration = new Trend("tier_50_duration", true);
const tier100Duration = new Trend("tier_100_duration", true);

const tier10Errors = new Rate("tier_10_errors");
const tier25Errors = new Rate("tier_25_errors");
const tier50Errors = new Rate("tier_50_errors");
const tier100Errors = new Rate("tier_100_errors");

export const options = {
  insecureSkipTLSVerify: true,
  scenarios: {
    tier_10: {
      executor: "ramping-vus",
      startTime: "0s",
      startVUs: 0,
      stages: [
        { duration: "10s", target: 10 },
        { duration: "45s", target: 10 },
      ],
      gracefulRampDown: "5s",
      env: { TIER: "10" },
    },
    tier_25: {
      executor: "ramping-vus",
      startTime: "55s",
      startVUs: 10,
      stages: [
        { duration: "10s", target: 25 },
        { duration: "45s", target: 25 },
      ],
      gracefulRampDown: "5s",
      env: { TIER: "25" },
    },
    tier_50: {
      executor: "ramping-vus",
      startTime: "110s",
      startVUs: 25,
      stages: [
        { duration: "10s", target: 50 },
        { duration: "45s", target: 50 },
      ],
      gracefulRampDown: "5s",
      env: { TIER: "50" },
    },
    tier_100: {
      executor: "ramping-vus",
      startTime: "165s",
      startVUs: 50,
      stages: [
        { duration: "10s", target: 100 },
        { duration: "45s", target: 100 },
        { duration: "15s", target: 0 },
      ],
      gracefulRampDown: "5s",
      env: { TIER: "100" },
    },
  },
};

export function setup() {
  return assertSessionsConfigured();
}

function recordTierMetric(tier, res, ok) {
  const dur = res.timings.duration;
  const isErr = !ok;
  if (tier === "10") {
    tier10Duration.add(dur);
    tier10Errors.add(isErr);
  } else if (tier === "25") {
    tier25Duration.add(dur);
    tier25Errors.add(isErr);
  } else if (tier === "50") {
    tier50Duration.add(dur);
    tier50Errors.add(isErr);
  } else if (tier === "100") {
    tier100Duration.add(dur);
    tier100Errors.add(isErr);
  }
}

const ROUTES = [
  { path: "/", label: "dashboard" },
  { path: "/inventory", label: "inventory" },
  { path: "/orders-procurement", label: "purchase_orders" },
];

export default function () {
  const tier = __ENV.TIER || "10";

  for (const route of ROUTES) {
    const res = http.get(
      `${BASE_URL}${route.path}`,
      authedParams(__VU, { endpoint: route.label, tier }),
    );
    const ok = checkAuthedPage(res, route.label);
    recordTierMetric(tier, res, ok);
    sleep(0.5);
  }

  sleep(0.5);
}

export function handleSummary(data) {
  const tiers = [
    { vus: 10, dur: "tier_10_duration", err: "tier_10_errors" },
    { vus: 25, dur: "tier_25_duration", err: "tier_25_errors" },
    { vus: 50, dur: "tier_50_duration", err: "tier_50_errors" },
    { vus: 100, dur: "tier_100_duration", err: "tier_100_errors" },
  ];

  const rows = tiers.map(({ vus, dur, err }) => {
    const d = data.metrics[dur]?.values || {};
    const e = data.metrics[err]?.values || {};
    return `| ${vus} | ${fmtMs(d.avg)} | ${fmtMs(d["p(95)"])} | ${fmtPct(e.rate)} |`;
  });

  const summaryTable = [
    "",
    "=== TEST B: STRESS TEST SUMMARY (Copy into TEST_REPORT_SUMMARY.md) ===",
    "| Virtual Users | Average Response Time | P95 Response Time | Error Rate |",
    "| :--- | :--- | :--- | :--- |",
    ...rows,
    "======================================================================",
    "",
  ].join("\n");

  return {
    stdout: summaryTable,
    "tests/load/results/stress-summary.json": JSON.stringify(data, null, 2),
  };
}
