import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { validCronSecret, MIN_CRON_SECRET_LENGTH } from "@/lib/cron-auth";
import { isAdminStaff, isQaStaff, isImsManager, isHeadCook } from "@/lib/auth-roles";
import { devBypassEnabled } from "@/lib/portal/dev-bypass";
import { errorMessage } from "@/lib/resources/result";
import { validateServerEnv } from "@/lib/env";
import { proxy } from "@/proxy";

describe("Defense security hardening checks", () => {
  beforeEach(() => {
    vi.stubEnv("IMS_APP_URL", "https://localhost:3003");
    vi.stubEnv("IMS_DEV_BYPASS", "false");
  });

  describe("Cron authentication & proxy allowlist", () => {
    const validSecret = "a".repeat(MIN_CRON_SECRET_LENGTH);

    it("rejects missing, wrong, and short (<32 char) CRON_SECRET", () => {
      expect(validCronSecret(null, validSecret)).toBe(false);
      expect(validCronSecret(`Bearer ${validSecret}`, undefined)).toBe(false);
      expect(validCronSecret("Bearer short-secret", "short-secret")).toBe(false);
      expect(validCronSecret(`Bearer ${"b".repeat(MIN_CRON_SECRET_LENGTH)}`, validSecret)).toBe(false);
    });

    it("accepts a matching 32+ char secret via Bearer or raw header", () => {
      expect(validCronSecret(`Bearer ${validSecret}`, validSecret)).toBe(true);
      expect(validCronSecret(validSecret, validSecret)).toBe(true);
    });

    it("allows /api/ai-insights/cron and /api/health through proxy without a session cookie", () => {
      const cronReq = new NextRequest("https://localhost:3003/api/ai-insights/cron", { method: "GET" });
      const cronRes = proxy(cronReq);
      expect(cronRes.status).toBe(200);

      const healthReq = new NextRequest("https://localhost:3003/api/health", { method: "GET" });
      const healthRes = proxy(healthReq);
      expect(healthRes.status).toBe(200);
    });

    it("still blocks protected API routes without a session cookie", () => {
      const req = new NextRequest("https://localhost:3003/api/ai-insights/chat", { method: "POST" });
      const res = proxy(req);
      expect(res.status).toBe(401);
    });
  });

  describe("Role checks reject substring spoofing and personal email/name patterns", () => {
    it("does not grant privileges via username/email/name substrings", () => {
      const spoofedAdmin = {
        id: "u1",
        name: "Jude Nitram",
        username: "2026-ADMIN-FAKE",
        email: "evil-admin@example.com",
      };
      const spoofedIms = {
        id: "u2",
        name: "Vince Neil",
        username: "2026-IMS-INTERN",
        email: "madejavinceneil@example.com",
      };
      const spoofedQa = {
        id: "u3",
        name: "Quality Assurance",
        username: "2026-QA-GUEST",
        email: "qa@example.com",
      };
      const spoofedCook = {
        id: "u4",
        name: "Head Cook",
        username: "2026-COOK-TEMP",
        email: "headcook@example.com",
      };

      expect(isAdminStaff(spoofedAdmin)).toBe(false);
      expect(isImsManager(spoofedIms)).toBe(false);
      expect(isQaStaff(spoofedQa)).toBe(false);
      expect(isHeadCook(spoofedCook)).toBe(false);
    });

    it("grants privileges from structured Portal role claims or exact allowlisted IDs", () => {
      expect(isAdminStaff({ id: "1", name: "A", username: "any-user", email: "a@x", role: "Admin" })).toBe(true);
      expect(isAdminStaff({ id: "1", name: "A", username: "2026-ADMIN-001", email: "a@x" })).toBe(true);
      expect(isQaStaff({ id: "2", name: "Q", username: "any-user", email: "q@x", role: "Quality Assurance" })).toBe(true);
      expect(isImsManager({ id: "3", name: "M", username: "any-user", email: "m@x", role: "IMS Manager" })).toBe(true);
      expect(isHeadCook({ id: "4", name: "C", username: "any-user", email: "c@x", role: "Head Cook" })).toBe(true);
    });
  });

  describe("Dev bypass requires explicit NODE_ENV=development", () => {
    it("throws if NODE_ENV is unset or test when IMS_DEV_BYPASS=true", () => {
      expect(() =>
        devBypassEnabled("https://localhost:3003", {
          IMS_DEV_BYPASS: "true",
          IMS_APP_URL: "https://localhost:3003",
        }),
      ).toThrow();
      expect(() =>
        devBypassEnabled("https://localhost:3003", {
          IMS_DEV_BYPASS: "true",
          NODE_ENV: "test",
          IMS_APP_URL: "https://localhost:3003",
        }),
      ).toThrow();
    });
  });

  describe("Error sanitization & env validation", () => {
    it("redacts Prisma and SQL error messages from client responses", () => {
      const prismaErr = new Error("Invalid `prisma.stockTransfers.findFirst()` invocation: column Foo does not exist");
      prismaErr.name = "PrismaClientKnownRequestError";
      expect(errorMessage(prismaErr)).toBe("An unexpected error occurred. Please try again.");
    });

    it("validates server environment variables", () => {
      expect(validateServerEnv({}).ok).toBe(false);
      expect(
        validateServerEnv({
          DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
          CRON_SECRET: "short",
        }).ok,
      ).toBe(false);
      expect(
        validateServerEnv({
          DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
          CRON_SECRET: "a".repeat(32),
        }).ok,
      ).toBe(true);
    });
  });
});
