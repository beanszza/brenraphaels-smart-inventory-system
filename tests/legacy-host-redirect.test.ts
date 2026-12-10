import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { appOrigin } from "@/lib/portal/config";
import { legacyHostRedirect } from "@/lib/portal/legacy-host";
import { proxy } from "@/proxy";

const NEW_ORIGIN = "https://ims.brenraphaels.tech";
const OLD_HOST = "br-sims.vercel.app";

function request(path: string, host: string, method = "GET") {
  return new NextRequest(`https://${host}${path}`, { method, headers: { host } });
}

beforeEach(() => {
  vi.stubEnv("IMS_APP_URL", NEW_ORIGIN);
  vi.stubEnv("IMS_LEGACY_HOSTS", ` ${OLD_HOST.toUpperCase()} `);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("production origins", () => {
  it("accepts the new public origin and still the old one", () => {
    expect(appOrigin()).toBe(NEW_ORIGIN);
    vi.stubEnv("IMS_APP_URL", "https://br-sims.vercel.app");
    expect(appOrigin()).toBe("https://br-sims.vercel.app");
  });

  it("still refuses any other origin", () => {
    vi.stubEnv("IMS_APP_URL", "https://evil.example");
    expect(() => appOrigin()).toThrow();
  });
});

describe("legacy host redirect", () => {
  it("moves a page on the old host to the same path and query on the public origin", () => {
    const response = legacyHostRedirect(request("/inventory?lot=42", OLD_HOST));
    expect(response?.status).toBe(308);
    expect(response?.headers.get("location")).toBe(`${NEW_ORIGIN}/inventory?lot=42`);
  });

  it("ignores a port on the old host", () => {
    expect(legacyHostRedirect(request("/", `${OLD_HOST}:443`))?.status).toBe(308);
  });

  it("leaves the public host and unknown hosts alone", () => {
    expect(legacyHostRedirect(request("/inventory", "ims.brenraphaels.tech"))).toBeNull();
    expect(legacyHostRedirect(request("/", "br-sims-git-x.vercel.app"))).toBeNull();
  });

  it("never moves API calls, so the POS, the shop and CREOMS keep calling the old host", () => {
    expect(legacyHostRedirect(request("/api/shop/stock", OLD_HOST))).toBeNull();
    expect(legacyHostRedirect(request("/api/pos/locations/sync", OLD_HOST, "POST"))).toBeNull();
    expect(legacyHostRedirect(request("/api/portal/callback?code=c&state=s", OLD_HOST))).toBeNull();
  });

  it("moves the sign-in start, so the handoff cookie and the Portal callback share one host", () => {
    expect(legacyHostRedirect(request("/api/portal/login?returnTo=%2F", OLD_HOST))?.headers.get("location")).toBe(
      `${NEW_ORIGIN}/api/portal/login?returnTo=%2F`,
    );
  });

  it("moves only reads: a form post on the old host is left alone", () => {
    expect(legacyHostRedirect(request("/inventory", OLD_HOST, "POST"))).toBeNull();
    expect(legacyHostRedirect(request("/inventory", OLD_HOST, "HEAD"))?.status).toBe(308);
  });

  it("does nothing when no legacy host is configured", () => {
    vi.stubEnv("IMS_LEGACY_HOSTS", "");
    expect(legacyHostRedirect(request("/", OLD_HOST))).toBeNull();
  });

  it("never redirects to itself when the public origin is also listed as legacy", () => {
    vi.stubEnv("IMS_LEGACY_HOSTS", "ims.brenraphaels.tech");
    expect(legacyHostRedirect(request("/", "ims.brenraphaels.tech"))).toBeNull();
  });
});

describe("proxy", () => {
  it("moves an old-host page before the origin check would refuse it", () => {
    const response = proxy(request("/inventory", OLD_HOST));
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(`${NEW_ORIGIN}/inventory`);
  });

  it("moves the old-host sign-in start, which is otherwise a public path", () => {
    const response = proxy(request("/api/portal/login?returnTo=%2F", OLD_HOST));
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(`${NEW_ORIGIN}/api/portal/login?returnTo=%2F`);
  });

  it("still lets the old-host server-to-server calls through", () => {
    expect(proxy(request("/api/shop/stock", OLD_HOST)).status).toBe(200);
  });

  it("sends a signed-out visitor on the public host to sign in there", () => {
    const response = proxy(request("/inventory", "ims.brenraphaels.tech"));
    expect(response.headers.get("location")).toBe(`${NEW_ORIGIN}/signing-in?returnTo=%2Finventory`);
  });
});
