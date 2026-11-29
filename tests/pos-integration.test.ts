import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { isAuthorizedPosRequest } from "@/lib/pos/auth";

const TEST_POS_KEY = "test-pos-service-key-00000000000000000000000000000000";

describe("POS integration security & proxy exemptions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("exempts inbound POS integration routes from browser session checks", () => {
    const endpoints = [
      "https://localhost:3003/api/pos/locations/sync",
      "https://localhost:3003/api/pos/stock-requests",
      "https://localhost:3003/api/pos/stock-requests/SR-000123/cancel",
      "https://localhost:3003/api/scms/locations/sync",
      "https://localhost:3003/api/scms/transfers/TRANS-2026-0001/receive-confirmation",
      "https://localhost:3003/api/StockTransfers/TRANS-2026-0001/status",
    ];

    for (const url of endpoints) {
      const req = new NextRequest(url, {
        method: url.includes("status") || url.includes("cancel") ? "PUT" : "POST",
      });
      const res = proxy(req);
      // External routes should not return 401 session_ended
      expect(res.status).not.toBe(401);
    }
  });

  it("verifies timing-safe authorization for POS service keys from env only", () => {
    vi.stubEnv("SCMS_API_KEY", TEST_POS_KEY);
    vi.stubEnv("SCMS_SERVICE_KEY", "");
    vi.stubEnv("POS_API_KEY", "");

    const authReq = new Request("https://br-sims.vercel.app/api/pos/locations/sync", {
      headers: {
        Authorization: `Bearer ${TEST_POS_KEY}`,
      },
    });
    expect(isAuthorizedPosRequest(authReq)).toBe(true);

    const badReq = new Request("https://br-sims.vercel.app/api/pos/locations/sync", {
      headers: {
        Authorization: "Bearer invalid-tampered-key-00000000000000000000000000000000",
      },
    });
    expect(isAuthorizedPosRequest(badReq)).toBe(false);

    const missingReq = new Request("https://br-sims.vercel.app/api/pos/locations/sync", {
      headers: {
        Authorization: "",
      },
    });
    expect(isAuthorizedPosRequest(missingReq)).toBe(false);
  });

  it("fails closed when no POS env keys are configured", () => {
    vi.stubEnv("SCMS_API_KEY", "");
    vi.stubEnv("SCMS_SERVICE_KEY", "");
    vi.stubEnv("POS_API_KEY", "");

    const req = new Request("https://br-sims.vercel.app/api/pos/locations/sync", {
      headers: {
        Authorization: `Bearer ${TEST_POS_KEY}`,
      },
    });
    expect(isAuthorizedPosRequest(req)).toBe(false);
  });
});

