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
 * Test C: Spike Testing
 *
 * Question: How does the system react to a sudden increase in users, and does it recover?
 *
 * Profile:
 *   - Phase 1 (Before Spike): 5 VUs for 30s
 *   - Phase 2 (During Spike): Sudden jump to 50 VUs in 5s, hold 30s
 *   - Phase 3 (After Spike / Recovery): Drop back to 5 VUs in 5s, hold 60s
 *
 * Recommended target: Local production build (https://localhost:3003) via local-https-proxy.mjs.
 * Tip: Run with K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=tests/load/results/spike-report.html
 * so you can visually measure exact Recovery Time (seconds) on the timeline graph.
 */

const beforeDuration = new Trend("spike_before_duration", true);
const duringDuration = new Trend("spike_during_duration", true);
const afterDuration = new Trend("spike_after_duration", true);

const beforeErrors = new Rate("spike_before_errors");
const duringErrors = new Rate("spike_during_errors");
const afterErrors = new Rate("spike_after_errors");

export const options = {
  insecureSkipTLSVerify: true,
  scenarios: {
    before_spike: {
      executor: "constant-vus",
      vus: 5,
      duration: "30s",
      startTime: "0s",
      env: { PHASE: "before" },
    },
    during_spike: {
      executor: "ramping-vus",
      startTime: "30s",
      startVUs: 5,
      stages: [
        { duration: "5s", target: 50 },
        { duration: "30s", target: 50 },
        { duration: "5s", target: 5 },
      ],
      gracefulRampDown: "5s",
      env: { PHASE: "during" },
    },
    after_spike: {
      executor: "constant-vus",
      vus: 5,
      duration: "60s",
      startTime: "70s",
      env: { PHASE: "after" },
    },
  },
};

export function setup() {
  return assertSessionsConfigured();
}

function recordPhaseMetric(phase, res, ok) {
  const dur = res.timings.duration;
  const isErr = !ok;
  if (phase === "before") {
    beforeDuration.add(dur);
    beforeErrors.add(isErr);
  } else if (phase === "during") {
    duringDuration.add(dur);
    duringErrors.add(isErr);
  } else if (phase === "after") {
    afterDuration.add(dur);
    afterErrors.add(isErr);
  }
}

const ROUTES = [
  { path: "/", label: "dashboard" },
  { path: "/inventory", label: "inventory" },
  { path: "/orders-procurement", label: "purchase_orders" },
];

export default function () {
  const phase = __ENV.PHASE || "before";

  for (const route of ROUTES) {
    const res = http.get(
      `${BASE_URL}${route.path}`,
      authedParams(__VU, { endpoint: route.label, phase }),
    );
    const ok = checkAuthedPage(res, route.label);
    recordPhaseMetric(phase, res, ok);
    sleep(0.5);
  }

  sleep(0.5);
}

export function handleSummary(data) {
  const b = data.metrics.spike_before_duration?.values || {};
  const d = data.metrics.spike_during_duration?.values || {};
  const a = data.metrics.spike_after_duration?.values || {};

  const bErr = data.metrics.spike_before_errors?.values || {};
  const dErr = data.metrics.spike_during_errors?.values || {};
  const aErr = data.metrics.spike_after_errors?.values || {};

  const summaryTable = [
    "",
    "=== TEST C: SPIKE TEST SUMMARY (Copy into TEST_REPORT_SUMMARY.md) ===",
    "| Phase | Virtual Users | Avg Response Time | P95 Response Time | Error Rate |",
    "| :--- | :--- | :--- | :--- | :--- |",
    `| Before Spike (0-30s) | 5 | ${fmtMs(b.avg)} | ${fmtMs(b["p(95)"])} | ${fmtPct(bErr.rate)} |`,
    `| During Spike (30-70s) | 5 -> 50 -> 5 | ${fmtMs(d.avg)} | ${fmtMs(d["p(95)"])} | ${fmtPct(dErr.rate)} |`,
    `| After Spike (70-130s) | 5 | ${fmtMs(a.avg)} | ${fmtMs(a["p(95)"])} | ${fmtPct(aErr.rate)} |`,
    "Note: Check spike-report.html timeline after t=70s to record exact Recovery Time (seconds).",
    "=====================================================================",
    "",
  ].join("\n");

  return {
    stdout: summaryTable,
    "tests/load/results/spike-summary.json": JSON.stringify(data, null, 2),
  };
}
