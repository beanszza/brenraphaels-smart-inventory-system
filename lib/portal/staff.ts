import { cache } from "react";
import { auditContext, auditVersion, recordAudit } from "@/lib/audit";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import { moduleForPath } from "@/components/shared/SidebarNav";
import { accessFor, modulesFor } from "./access";
import { SESSION_COOKIE, SIGNING_IN_PATH, MODULES, type Module } from "./config";
import { DEV_STAFF, devBypassEnabled } from "./dev-bypass";
import { safeReturnTo } from "./return-to";
import type { Staff } from "./client";

/** A denial is attributed only when the Portal has independently confirmed identity. */
async function auditDenial(module: string, handle: string | undefined, requestHeaders: Headers, known?: Staff) {
  try {
    const held = known ? null : await modulesFor(handle);
    const staff = known ?? (held?.decision === "allowed" ? held.staff : undefined);
    if (!staff) return;
    const context = await auditContext(requestHeaders);
    await recordAudit(staff, { module: null, action: "ims.access_denied", outcome: "failure",
      target: { type: "module", id: module, name: module },
      description: `${staff.name} was denied access to ${module}`,
      version: auditVersion(context.request_id), context });
  } catch (error) { console.error("Access denial could not be audited", error); }
}

/** Deduplicates identical Portal module checks within a single React Server render. */
const checkModuleForRequest = cache(async (handle: string | undefined, module: Module) =>
  accessFor(handle).check(module),
);

/** Pages and server actions must call this before loading or mutating data. */
export async function requireModule(module: Module): Promise<Staff> {
  const requestHeaders = await headers();
  const requestUrl = requestHeaders.get("x-ims-request-url");
  if (requestUrl && devBypassEnabled(requestUrl)) return DEV_STAFF;
  const result = await checkModuleForRequest(
    (await cookies()).get(SESSION_COOKIE)?.value,
    module,
  );
  if (result.decision === "allowed") return result.staff;
  const returnTo = encodeURIComponent(
    safeReturnTo(requestHeaders.get("x-return-to")),
  );
  switch (result.decision) {
    case "invalid":
      redirect(`${SIGNING_IN_PATH}?returnTo=${returnTo}`);
    case "denied":
      await auditDenial(module, (await cookies()).get(SESSION_COOKIE)?.value, requestHeaders);
      redirect("/no-access");
    case "unavailable":
      redirect(`/unavailable?returnTo=${returnTo}`);
  }
}

/**
 * For work shared by more than one Module (e.g. the GRN list both receiving tabs need):
 * allowed when the Staff member holds any of them. Modules are asked in order and the first
 * allowed one wins, so list the most commonly held first. Revocation or an outage still wins.
 */
export async function requireAnyModule(modules: readonly Module[]): Promise<Staff> {
  const requestHeaders = await headers();
  const requestUrl = requestHeaders.get("x-ims-request-url");
  if (requestUrl && devBypassEnabled(requestUrl)) return DEV_STAFF;
  const access = accessFor((await cookies()).get(SESSION_COOKIE)?.value);
  let invalid = false;
  let unavailable = false;
  for (const candidate of modules) {
    const result = await access.check(candidate);
    if (result.decision === "allowed") return result.staff;
    if (result.decision === "invalid") { invalid = true; break; }
    if (result.decision === "unavailable") { unavailable = true; break; }
  }
  const returnTo = encodeURIComponent(safeReturnTo(requestHeaders.get("x-return-to")));
  if (invalid) redirect(`${SIGNING_IN_PATH}?returnTo=${returnTo}`);
  if (unavailable) redirect(`/unavailable?returnTo=${returnTo}`);
  await auditDenial(modules.join(" / "), (await cookies()).get(SESSION_COOKIE)?.value, requestHeaders);
  redirect("/no-access");
}

/**
 * The page shell asks for every Module the Staff member holds, then sends them to the
 * no-access page when they hold none or do not hold the one that owns the requested page.
 */
export async function requireShell(
  pathname: string,
): Promise<{ staff: Staff; modules: Module[] }> {
  const requestHeaders = await headers();
  const requestUrl = requestHeaders.get("x-ims-request-url");
  if (requestUrl && devBypassEnabled(requestUrl)) {
    return { staff: DEV_STAFF, modules: [...MODULES] };
  }
  const result = await modulesFor((await cookies()).get(SESSION_COOKIE)?.value);
  const returnTo = encodeURIComponent(safeReturnTo(pathname));
  switch (result.decision) {
    case "invalid":
      redirect(`${SIGNING_IN_PATH}?returnTo=${returnTo}`);
    case "denied":
      await auditDenial(moduleForPath(pathname) ?? pathname, (await cookies()).get(SESSION_COOKIE)?.value, requestHeaders);
      redirect("/no-access");
    case "unavailable":
      redirect(`/unavailable?returnTo=${returnTo}`);
  }
  const owner = moduleForPath(pathname);
  if (!owner || !result.modules.includes(owner)) {
    await auditDenial(owner ?? pathname, undefined, requestHeaders, result.staff);
    redirect("/no-access");
  }
  return { staff: result.staff, modules: result.modules };
}

/** Route handlers must return the denial before executing any data operation. */
export async function requireRouteModule(
  request: NextRequest,
  module: Module,
): Promise<{ ok: true; staff: Staff } | { ok: false; response: NextResponse }> {
  if (devBypassEnabled(request.url)) return { ok: true, staff: DEV_STAFF };
  const result = await accessFor(
    request.cookies.get(SESSION_COOKIE)?.value,
  ).check(module);
  if (result.decision === "allowed") return { ok: true, staff: result.staff };
  if (result.decision === "denied") await auditDenial(module, request.cookies.get(SESSION_COOKIE)?.value, request.headers);
  return {
    ok: false,
    response: NextResponse.json(
      { error: result.decision },
      {
        status:
          result.decision === "invalid"
            ? 401
            : result.decision === "denied"
              ? 403
              : 503,
        headers: { "Cache-Control": "no-store" },
      },
    ),
  };
}
