import {
  portalClient,
  type PortalPort,
  type Staff,
  type Validation,
} from "./client";
import { MODULES, type Module } from "./config";
import { isAdminStaff, isHeadCook, isImsManager, isQaStaff } from "@/lib/auth-roles";

type InterimGrant = {
  /** When set, the Portal must still grant this Module; the role then picks the new Module. */
  via?: Module;
  who: (staff: Staff) => boolean;
};

/** Staff holding Production & Quality without a recognised production role saw every tab before the split. */
const noProductionRole = (staff: Staff) => !isImsManager(staff) && !isHeadCook(staff) && !isQaStaff(staff);

/**
 * Interim grants for Modules the Portal cannot assign yet: its IMS checkbox list still has only the
 * original seven. Until it lists the new Modules, they follow the same role checks the screens used
 * before they were split. Once the Portal allows a Module itself, its answer is used; this only adds.
 */
const INTERIM_GRANTS: Partial<Record<Module, InterimGrant>> = {
  "Inbound Processing": { who: (staff) => isImsManager(staff) || isAdminStaff(staff) },
  "Production Operations": {
    via: "Production & Quality",
    who: (staff) => isImsManager(staff) || isAdminStaff(staff) || noProductionRole(staff),
  },
  "Kitchen Operations": {
    via: "Production & Quality",
    who: (staff) => isHeadCook(staff) || isAdminStaff(staff) || noProductionRole(staff),
  },
  "Quality Control": {
    via: "Production & Quality",
    who: (staff) => isQaStaff(staff) || isAdminStaff(staff) || noProductionRole(staff),
  },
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
        const basis = interim.via ? await portal.validate(handle, interim.via) : await check("Dashboard");
        if (basis.decision === "invalid" || basis.decision === "unavailable") return basis;
        return basis.decision === "allowed" && interim.who(basis.staff) ? basis : result;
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
  const portalAllows = (name: Module) => results[(owned as readonly Module[]).indexOf(name)]?.decision === "allowed";
  const held = owned.filter((name, i) => {
    if (results[i].decision === "allowed") return true;
    const interim = INTERIM_GRANTS[name];
    if (!interim) return false;
    return (!interim.via || portalAllows(interim.via)) && interim.who(first.staff);
  });
  return { decision: "allowed", staff: first.staff, modules: ["Dashboard", ...held] };
}
