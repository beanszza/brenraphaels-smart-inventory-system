import { check } from "k6";

/**
 * Shared configuration and helpers for api-sims k6 performance tests.
 *
 * Environment variables:
 *   BASE_URL      - Target origin (default: https://localhost:3003)
 *   IMS_SESSIONS  - Comma-separated list of 1 to 4 ims_session cookie values
 *   IMS_SESSION   - Single ims_session cookie value (fallback if IMS_SESSIONS is unset)
 */

export const BASE_URL = (__ENV.BASE_URL || "https://localhost:3003").replace(/\/+$/, "");

function parseSessions() {
  const multi = (__ENV.IMS_SESSIONS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (multi.length > 0) return multi;

  const single = (__ENV.IMS_SESSION || "").trim();
  if (single) return [single];

  return [];
}

export const SESSIONS = parseSessions();

/**
 * Validates that at least one ims_session cookie was provided before running.
 * Call inside k6's setup() lifecycle hook.
 */
export function assertSessionsConfigured() {
  if (SESSIONS.length === 0) {
    throw new Error(
      "Missing session cookie. Set IMS_SESSION or IMS_SESSIONS (comma-separated, 1-4 cookies) before running k6.",
    );
  }
  return {
    baseUrl: BASE_URL,
    sessionCount: SESSIONS.length,
  };
}

/**
 * Picks a session cookie for the current Virtual User, rotating evenly across
 * the configured 1-4 accounts.
 */
export function sessionForVu(vuId) {
  return SESSIONS[(vuId - 1) % SESSIONS.length];
}

/**
 * Builds request parameters for authenticated Next.js App Router pages.
 * Disables automatic redirects so redirects to /signing-in, /no-access, or
 * /unavailable are immediately detected as failures rather than masked by 200 OK.
 */
export function authedParams(vuId, tags = {}) {
  const session = sessionForVu(vuId);
  return {
    redirects: 0,
    headers: {
      Cookie: `ims_session=${session}`,
      Accept: "text/html,application/xhtml+xml",
    },
    tags,
  };
}

/**
 * Verifies an authenticated SSR page response succeeded (HTTP 200) and did not
 * redirect to auth/error routes.
 */
export function checkAuthedPage(res, pageLabel) {
  const location = res.headers["Location"] || res.headers["location"] || "";
  return check(res, {
    [`${pageLabel}: status is 200`]: (r) => r.status === 200,
    [`${pageLabel}: not redirected to /signing-in`]: () => !location.includes("/signing-in"),
    [`${pageLabel}: not redirected to /no-access`]: () => !location.includes("/no-access"),
    [`${pageLabel}: not redirected to /unavailable`]: () => !location.includes("/unavailable"),
  });
}

/**
 * Verifies /api/portal/login initiates the PKCE handoff cleanly (HTTP 307 +
 * ims_handoff cookie) without following the redirect to the external Portal.
 */
export function checkLoginHandoff(res) {
  const setCookie = res.headers["Set-Cookie"] || res.headers["set-cookie"] || "";
  const location = res.headers["Location"] || res.headers["location"] || "";
  return check(res, {
    "login handoff: status is 307": (r) => r.status === 307,
    "login handoff: sets ims_handoff cookie": () => String(setCookie).includes("ims_handoff="),
    "login handoff: redirects to portal authorize": () =>
      String(location).includes("/api/integrations/authorize"),
  });
}

export function fmtMs(val) {
  return typeof val === "number" && Number.isFinite(val) ? `${val.toFixed(1)} ms` : "N/A";
}

export function fmtPct(rate) {
  return typeof rate === "number" && Number.isFinite(rate) ? `${(rate * 100).toFixed(2)}%` : "N/A";
}

export function fmtNum(val) {
  return typeof val === "number" && Number.isFinite(val) ? val.toFixed(2) : "N/A";
}
