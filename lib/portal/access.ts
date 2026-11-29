import {
  portalClient,
  type PortalPort,
  type Staff,
  type Validation,
} from "./client";
import { MODULES, type Module } from "./config";
import { isAdminStaff, isImsManager } from "@/lib/auth-roles";

/**
 * Interim grants for Modules the Portal cannot assign yet. The Portal's IMS checkbox list does not
 * have "Inbound Processing" so far; until it does, the IMS Manager and Admin hold it by role.
 * Once the Portal allows the Module itself, its answer is used and this only adds, never removes.
 */
const INTERIM_GRANTS: Partial<Record<Module, (staff: Staff) => boolean>> = {
  "Inbound Processing": (staff) => isImsManager(staff) || isAdminStaff(staff),
};

/** A new checker per request; no session or grant is cached between requests. */
export function accessFor(
  handle: string | undefined,
  { portal = portalClient }: { portal?: PortalPort } = {},
) {
  async function check(module: Module): Promise<Validation> {
    if (!handle) return { decision: "invalid" };
    try {
      if (module !== "Dashboard") {
        const result = await portal.validate(handle, module);
        const interim = INTERIM_GRANTS[module];
        if (result.decision !== "denied" || !interim) return result;
        // Identity comes only from the Portal confirming another Module this Staff member holds.
        const any = await check("Dashboard");
        return any.decision === "allowed" && interim(any.staff) ? any : result;
      }
      const results = await Promise.all(
        MODULES.map((name) => portal.validate(handle, name)),
      );
      // Revocation or an outage always denies, even if a concurrent answer allowed a Module.
      return (
        results.find((r) => r.decision === "invalid") ??
        results.find((r) => r.decision === "unavailable") ??
        results.find((r) => r.decision === "allowed") ?? { decision: "denied" }
      );
    } catch {
      return { decision: "unavailable" };
    }
  }
  return { check };
}

export type HeldModules =
  | { decision: "allowed"; staff: Staff; modules: Module[] }
  | { decision: "invalid" | "denied" | "unavailable" };

/**
 * Every Module the Staff member holds right now, with Dashboard first when any is held.
 * Asked of the Portal on each call, so a revoked Module drops out on the next load.
 */
export async function modulesFor(
  handle: string | undefined,
  { portal = portalClient }: { portal?: PortalPort } = {},
): Promise<HeldModules> {
  if (!handle) return { decision: "invalid" };
  const owned = MODULES.filter((name) => name !== "Dashboard");
  let results: Validation[];
  try {
    results = await Promise.all(owned.map((name) => portal.validate(handle, name)));
  } catch {
    return { decision: "unavailable" };
  }
  // Revocation or an outage always denies, even if a concurrent answer allowed a Module.
  if (results.some((r) => r.decision === "invalid")) return { decision: "invalid" };
  if (results.some((r) => r.decision === "unavailable")) return { decision: "unavailable" };
  const first = results.find((r) => r.decision === "allowed");
  if (!first || first.decision !== "allowed") return { decision: "denied" };
  const held = owned.filter((name, i) =>
    results[i].decision === "allowed" || (INTERIM_GRANTS[name]?.(first.staff) ?? false));
  return { decision: "allowed", staff: first.staff, modules: ["Dashboard", ...held] };
}
