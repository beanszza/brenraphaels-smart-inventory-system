import { NextResponse, type NextRequest } from "next/server";
import { devBypassEnabled } from "@/lib/portal/dev-bypass";
import { appOrigin, SESSION_COOKIE, SIGNING_IN_PATH } from "@/lib/portal/config";
import { legacyHostRedirect } from "@/lib/portal/legacy-host";

const PUBLIC_PATHS = new Set([
  "/api/portal/login",
  "/api/portal/callback",
  "/api/portal/logout",
  "/signing-in",
  "/sign-in-error",
  "/no-access",
  "/unavailable",
]);

/** External server-to-server endpoints called by external systems (e.g. POS) */
function isExternalIntegrationPath(pathname: string): boolean {
  return (
    pathname === "/api/shop/stock" ||
    pathname === "/api/shop/products" ||
    pathname === "/api/shop/inventory" ||
    pathname === "/api/shop/lots" ||
    pathname === "/api/shop/write-offs" ||
    pathname === "/api/inventory/low-stock-digest/cron" ||
    pathname === "/api/pos/locations/sync" ||
    pathname === "/api/pos/stock-requests" ||
    pathname.startsWith("/api/pos/stock-requests/") ||
    pathname === "/api/scms/locations/sync" ||
    pathname.startsWith("/api/scms/transfers/") ||
    (pathname.startsWith("/api/StockTransfers/") && pathname.endsWith("/status"))
  );
}

/** Presence is only an early check. Each protected operation must also use its Module guard. */
export function proxy(request: NextRequest) {
  // A page on an old IMS host moves to the public one first (IMS_LEGACY_HOSTS).
  const moved = legacyHostRedirect(request);
  if (moved) return moved;
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname) || isExternalIntegrationPath(pathname)) {
    return NextResponse.next();
  }
  const bypass = devBypassEnabled(request.url);
  if (request.nextUrl.origin !== appOrigin()) {
    return NextResponse.json({ error: "untrusted_origin" }, { status: 400 });
  }
  const returnTo = `${pathname}${search}`;
  if (!bypass && !request.cookies.get(SESSION_COOKIE)?.value) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "session_ended" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    const login = new URL(SIGNING_IN_PATH, appOrigin());
    login.searchParams.set("returnTo", returnTo);
    return NextResponse.redirect(login);
  }
  const headers = new Headers(request.headers);
  headers.set("x-return-to", returnTo);
  headers.set("x-ims-request-url", request.url);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/((?!_next/static/|_next/image|favicon.ico|icon.png|apple-icon.png|images/|uploads/|fonts/).*)",
  ],
};
