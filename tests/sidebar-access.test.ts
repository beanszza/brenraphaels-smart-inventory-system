import { describe, expect, it } from "vitest";
import { accessFor, modulesFor } from "@/lib/portal/access";
import type { PortalPort, Validation } from "@/lib/portal/client";
import type { Module } from "@/lib/portal/config";
import { moduleForPath, visibleNavGroups } from "@/components/shared/SidebarNav";
import { getStaffRoleLabel } from "@/lib/auth-roles";

const staff = {
  id: "staff-1",
  name: "Ada",
  username: "2026-AB-001",
  email: "ada@example.com",
};
const holding = (held: string[]): PortalPort => ({
  exchange: async () => ({ ok: false, reason: "rejected" }),
  validate: async (_handle, module): Promise<Validation> =>
    held.includes(module) ? { decision: "allowed", staff } : { decision: "denied" },
});
const names = (groups: ReturnType<typeof visibleNavGroups>) =>
  groups.flatMap((g) => g.items.map((i) => i.name));

describe("Modules held by Staff", () => {
  it("lists exactly the Modules the Portal allows, plus Dashboard", async () => {
    const result = await modulesFor("handle", {
      portal: holding(["Inventory", "Production & Quality"]),
    });
    expect(result).toEqual({
      decision: "allowed",
      staff,
      // Without a recognised production role, Production & Quality opens every production tab, as before.
      modules: ["Dashboard", "Inventory", "Production & Quality", "Production Operations", "Kitchen Operations", "Quality Control"],
    });
  });
  it("denies Staff holding no Module", async () => {
    expect(await modulesFor("handle", { portal: holding([]) })).toEqual({
      decision: "denied",
    });
  });
  it("reflects a revoked Module on the next load", async () => {
    let held = ["Inventory", "Stock Transfer"];
    const portal: PortalPort = {
      ...holding([]),
      validate: async (h, m) => holding(held).validate(h, m),
    };
    const first = await modulesFor("handle", { portal });
    held = ["Inventory"];
    const second = await modulesFor("handle", { portal });
    expect(first.decision === "allowed" && first.modules).toContain("Stock Transfer");
    expect(second.decision === "allowed" && second.modules).not.toContain("Stock Transfer");
  });
  it("passes through invalid sessions and outages", async () => {
    expect(await modulesFor(undefined, { portal: holding(["Inventory"]) })).toEqual({
      decision: "invalid",
    });
    const outage: PortalPort = {
      ...holding([]),
      validate: async () => ({ decision: "unavailable" }),
    };
    expect(await modulesFor("handle", { portal: outage })).toEqual({
      decision: "unavailable",
    });
    const throwing: PortalPort = {
      ...holding([]),
      validate: async () => {
        throw new Error("offline");
      },
    };
    expect(await modulesFor("handle", { portal: throwing })).toEqual({
      decision: "unavailable",
    });
  });
  it("lets an invalid session win over concurrent allowed answers", async () => {
    const portal: PortalPort = {
      ...holding([]),
      validate: async (_h, module): Promise<Validation> =>
        module === "Inventory"
          ? { decision: "allowed", staff }
          : { decision: "invalid" },
    };
    expect(await modulesFor("handle", { portal })).toEqual({ decision: "invalid" });
  });
});

describe("Sidebar items", () => {
  it("shows Head Cook-style access as Dashboard, Kitchen Operations, Raw Materials, Finished Products, and Tools", () => {
    expect(
      names(visibleNavGroups(["Dashboard", "Inventory", "Production & Quality", "Kitchen Operations"])),
    ).toEqual([
      "Dashboard",
      "Kitchen Operations",
      "Raw Materials",
      "Finished Products",
      "Tools",
    ]);
  });
  it("shows Stock Write-Off only to staff authorized for stock write-off (Admin / IMS Manager)", () => {
    expect(
      names(visibleNavGroups(["Inventory"], false, false)),
    ).toEqual(["Raw Materials", "Finished Products", "Tools"]);

    expect(
      names(visibleNavGroups(["Inventory"], false, true)),
    ).toEqual(["Raw Materials", "Finished Products", "Tools", "Stock Write-Off"]);
  });
  it("drops groups left empty", () => {
    const groups = visibleNavGroups(["Dashboard"]);
    expect(groups.map((g) => g.label)).toEqual(["Overview"]);
  });
  it("shows nothing when no Module is held", () => {
    expect(visibleNavGroups([])).toEqual([]);
  });
  it("shows Recipes sidebar tab only to Admin holding Resources & Suppliers", () => {
    expect(names(visibleNavGroups(["Resources & Suppliers"], false))).toEqual([
      "Resources & Suppliers",
    ]);
    expect(names(visibleNavGroups(["Resources & Suppliers"], true))).toEqual([
      "Resources & Suppliers",
      "Recipes",
    ]);
    expect(moduleForPath("/recipes")).toBe("Resources & Suppliers");
  });
});

describe("Owning Module of a page address", () => {
  it.each([
    ["/", "Dashboard"],
    ["/inventory", "Inventory"],
    ["/inventory/raw-materials", "Inventory"],
    ["/inventory/tools", "Inventory"],
    ["/inventory/finished-products", "Inventory"],
    ["/inventory/write-off", "Inventory"],
    ["/orders-procurement/edit-pr/42", "Orders & Procurement"],
    ["/resources-suppliers/logs", "Resources & Suppliers"],
    ["/traceability", "Inventory"],
    ["/stock-transfer", "Stock Transfer"],
    ["/branch-requests", "Stock Transfer"],
    ["/distribution-analytics", "Stock Transfer"],
    ["/distribution", "Stock Transfer"],
  ])("%s belongs to %s", (path, module) => {
    expect(moduleForPath(path)).toBe(module);
  });
  it("does not match on a shared string prefix", () => {
    expect(moduleForPath("/inventory-secrets")).toBeUndefined();
  });
  it("has no Module for an unknown address", () => {
    expect(moduleForPath("/settings")).toBeUndefined();
  });
});

describe("Goods Receiving and Inbound Processing are separate Modules", () => {
  it("owns each page with its own Module", () => {
    expect(moduleForPath("/goods-receiving")).toBe("Goods Receiving");
    expect(moduleForPath("/goods-receiving/logs")).toBe("Goods Receiving");
    expect(moduleForPath("/inbound-processing")).toBe("Inbound Processing");
    expect(moduleForPath("/inbound-processing/logs")).toBe("Inbound Processing");
  });
  it("shows each sidebar tab only to Staff holding its Module", () => {
    expect(names(visibleNavGroups(["Dashboard", "Goods Receiving"]))).toEqual(["Dashboard", "Goods Receiving"]);
    expect(names(visibleNavGroups(["Dashboard", "Inbound Processing"]))).toEqual(["Dashboard", "Inbound Processing"]);
    expect(names(visibleNavGroups(["Goods Receiving", "Inbound Processing"]))).toEqual(["Goods Receiving", "Inbound Processing"]);
  });
});

describe("interim Inbound Processing grant until the Portal has the checkbox", () => {
  const imsManager = { id: "vm", name: "Vince Neil Madeja", username: "2026-VM-007", email: "ims@example.test" };
  const qa = { id: "qa", name: "Quality Assurance", username: "2026-JP-008", email: "qa@example.test" };
  const as = (who: typeof staff, held: string[]): PortalPort => ({
    exchange: async () => ({ ok: false, reason: "rejected" }),
    validate: async (_handle, module): Promise<Validation> =>
      held.includes(module) ? { decision: "allowed", staff: who } : { decision: "denied" },
  });

  it("gives the IMS Manager Inbound Processing even though the Portal does not list it", async () => {
    const result = await modulesFor("handle", { portal: as(imsManager, ["Inventory", "Stock Transfer"]) });
    expect(result.decision === "allowed" && result.modules).toContain("Inbound Processing");
    expect((await accessFor("handle", { portal: as(imsManager, ["Inventory"]) }).check("Inbound Processing")).decision).toBe("allowed");
  });

  it("does not give it to QA or other Staff", async () => {
    const result = await modulesFor("handle", { portal: as(qa, ["Goods Receiving"]) });
    expect(result.decision === "allowed" && result.modules).not.toContain("Inbound Processing");
    expect((await accessFor("handle", { portal: as(qa, ["Goods Receiving"]) }).check("Inbound Processing")).decision).toBe("denied");
    expect((await accessFor("handle", { portal: as(staff, ["Inventory"]) }).check("Inbound Processing")).decision).toBe("denied");
  });

  it("never revives a revoked session or an IMS Manager with no Module at all", async () => {
    expect((await accessFor("handle", { portal: as(imsManager, []) }).check("Inbound Processing")).decision).toBe("denied");
    const expired: PortalPort = { ...as(imsManager, []), validate: async () => ({ decision: "invalid" }) };
    expect((await accessFor("handle", { portal: expired }).check("Inbound Processing")).decision).toBe("invalid");
  });

  it("does not hand out Goods Receiving to the IMS Manager", async () => {
    const result = await modulesFor("handle", { portal: as(imsManager, ["Inventory"]) });
    expect(result.decision === "allowed" && result.modules).not.toContain("Goods Receiving");
  });
});

describe("Production & Quality split into one tab per role", () => {
  const person = (username: string, name: string) => ({ id: username, name, username, email: `${username}@example.test` });
  const imsManager = person("2026-VM-007", "Vince Neil Madeja");
  const headCook = person("2026-BD-009", "Head Cook");
  const qa = person("2026-JP-008", "Quality Assurance");
  const admin = person("2026-ADMIN-001", "Admin");
  const PRODUCTION = ["Production Operations", "Kitchen Operations", "Quality Control"];
  const as = (who: typeof staff, held: string[]): PortalPort => ({
    exchange: async () => ({ ok: false, reason: "rejected" }),
    validate: async (_handle, module): Promise<Validation> =>
      held.includes(module) ? { decision: "allowed", staff: who } : { decision: "denied" },
  });
  const productionTabs = async (who: typeof staff, held: string[]) => {
    const result = await modulesFor("handle", { portal: as(who, held) });
    return result.decision === "allowed" ? result.modules.filter((m) => PRODUCTION.includes(m)) : [];
  };

  it.each([
    ["IMS Manager", imsManager, ["Production Operations"]],
    ["Head Cook", headCook, ["Kitchen Operations"]],
    ["QA", qa, ["Quality Control"]],
    ["Admin", admin, PRODUCTION],
  ] as const)("gives the %s only their own production tab", async (_role, who, expected) => {
    expect(await productionTabs(who, ["Inventory", "Production & Quality"])).toEqual(expected);
    for (const tab of PRODUCTION) {
      const decision = (await accessFor("handle", { portal: as(who, ["Production & Quality"]) }).check(tab as Module)).decision;
      expect(decision).toBe((expected as readonly string[]).includes(tab) ? "allowed" : "denied");
    }
  });

  it("gives no production tab when Production & Quality is unticked", async () => {
    for (const who of [imsManager, headCook, qa, admin]) {
      expect(await productionTabs(who, ["Inventory", "Goods Receiving"])).toEqual([]);
      expect((await accessFor("handle", { portal: as(who, ["Inventory"]) }).check("Kitchen Operations")).decision).toBe("denied");
    }
  });

  it("uses the Portal's own answer once it lists a new production Module", async () => {
    expect(await productionTabs(qa, ["Kitchen Operations"])).toEqual(["Kitchen Operations"]);
  });

  it("never revives an expired session", async () => {
    const expired: PortalPort = { ...as(headCook, []), validate: async () => ({ decision: "invalid" }) };
    expect((await accessFor("handle", { portal: expired }).check("Kitchen Operations")).decision).toBe("invalid");
  });

  it("owns each production page with its own Module and keeps the old address for logs", () => {
    expect(moduleForPath("/production-operations")).toBe("Production Operations");
    expect(moduleForPath("/production-operations/requests/new")).toBe("Production Operations");
    expect(moduleForPath("/kitchen-operations")).toBe("Kitchen Operations");
    expect(moduleForPath("/quality-control")).toBe("Quality Control");
    expect(moduleForPath("/production-quality/logs")).toBe("Production & Quality");
  });
});

describe("Sidebar profile role badge label", () => {
  const person = (username: string, name: string, email = `${username}@example.test`, role?: string) => ({
    id: username,
    name,
    username,
    email,
    ...(role ? { role } : {}),
  });

  it("maps each IMS role account to its canonical sidebar role label", () => {
    expect(getStaffRoleLabel(person("2026-ADMIN-001", "Jude Nitram"))).toBe("Admin");
    expect(getStaffRoleLabel(person("2026-VM-007", "Vince Neil Madeja"))).toBe("IMS Manager");
    expect(getStaffRoleLabel(person("2026-JP-008", "Quality Assurance"))).toBe("Quality Assurance");
    expect(getStaffRoleLabel(person("2026-BD-009", "Head Cook"))).toBe("Head Cook");
  });

  it("falls back to portal staff.role when provided and returns null otherwise", () => {
    expect(getStaffRoleLabel(person("2026-XX-001", "Staff Member", "staff@example.test", "Warehouse Staff"))).toBe("Warehouse Staff");
    expect(getStaffRoleLabel(person("2026-XX-002", "Staff Member"))).toBeNull();
  });
});
