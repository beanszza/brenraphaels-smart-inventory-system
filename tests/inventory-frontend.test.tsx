import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import InventoryPage, { fetchInventoryScreenData } from "@/app/(root)/inventory/page";
import { inventoryPages } from "@/lib/inventory/screen-data";
import { InventorySkeleton } from "@/components/inventory/InventorySkeleton";
const fake = vi.hoisted(() => ({ guard: vi.fn(), balances: vi.fn(), lots: vi.fn(), writeOffs: vi.fn() }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: fake.guard }));
vi.mock("@/app/actions/inventory/balances", () => ({ listInventory: fake.balances }));
vi.mock("@/app/actions/inventory/lots", () => ({ listLots: fake.lots }));
vi.mock("@/app/actions/inventory/write-offs", () => ({ listWriteOffs: fake.writeOffs }));
vi.mock("@/components/pages/ViewInventory", () => ({ default: ({ initialTotal }: { initialTotal: number }) => <div>Inventory total: {initialTotal}</div> }));
beforeEach(() => {
  vi.resetAllMocks();
  for (const load of [fake.balances, fake.lots]) load.mockResolvedValue({ success: true, data: { items: [], totalCount: 0 } });
  fake.writeOffs.mockResolvedValue({ success: true, data: [] });
});
it.each(["denied", "Portal unavailable"])("requires Inventory before reads: %s", async reason => {
  fake.guard.mockRejectedValue(new Error(reason));
  await expect(InventoryPage()).rejects.toThrow(reason);
  expect(fake.balances).not.toHaveBeenCalled();
  expect(fake.lots).not.toHaveBeenCalled();
});
it("renders server data after requiring the Module", async () => {
  expect(renderToStaticMarkup(await InventoryPage())).toContain("Inventory total: 0");
  expect(fake.guard).toHaveBeenCalledWith("Inventory");
});
it("loads subsequent pages for complete summaries and filters", async () => {
  const load = vi.fn().mockResolvedValueOnce({ success: true, data: { items: [1, 2], totalCount: 3 } })
    .mockResolvedValueOnce({ success: true, data: { items: [3], totalCount: 3 } });
  expect(await inventoryPages(load, "pageSize=2")).toEqual({ items: [1, 2, 3], totalCount: 3 });
  expect(load).toHaveBeenLastCalledWith("pageSize=2&page=2");
});
it("surfaces failed reads instead of empty success", async () => {
  fake.balances.mockResolvedValue({ success: false, message: "Offline" });
  await expect(InventoryPage()).rejects.toThrow("Inventory could not be loaded");
});
it("loads only section-scoped data for raw-materials, tools, and finished-products", async () => {
  const adminStaff = { id: "1", username: "admin", name: "Admin", email: "admin@example.com", role: "Admin" };

  await fetchInventoryScreenData(adminStaff, "raw-materials");
  expect(fake.balances).toHaveBeenCalledWith("section=raw-materials&pageSize=1000&page=1");
  expect(fake.lots).not.toHaveBeenCalled();
  expect(fake.writeOffs).not.toHaveBeenCalled();

  vi.clearAllMocks();
  fake.balances.mockResolvedValue({ success: true, data: { items: [], totalCount: 0 } });
  await fetchInventoryScreenData(adminStaff, "tools");
  expect(fake.balances).toHaveBeenCalledWith("section=tools&pageSize=1000&page=1");
  expect(fake.lots).not.toHaveBeenCalled();
  expect(fake.writeOffs).not.toHaveBeenCalled();

  vi.clearAllMocks();
  fake.balances.mockResolvedValue({ success: true, data: { items: [], totalCount: 0 } });
  await fetchInventoryScreenData(adminStaff, "finished-products");
  expect(fake.balances).toHaveBeenCalledWith("section=finished-products&pageSize=1000&page=1");
  expect(fake.lots).not.toHaveBeenCalled();
  expect(fake.writeOffs).not.toHaveBeenCalled();

  vi.clearAllMocks();
  fake.balances.mockResolvedValue({ success: true, data: { items: [], totalCount: 0 } });
  fake.lots.mockResolvedValue({ success: true, data: { items: [], totalCount: 0 } });
  fake.writeOffs.mockResolvedValue({ success: true, data: [] });
  await fetchInventoryScreenData(adminStaff, "write-off");
  expect(fake.balances).toHaveBeenCalledWith("pageSize=1000&page=1");
  expect(fake.lots).toHaveBeenCalledWith("status=Available&pageSize=500&page=1");
  expect(fake.writeOffs).toHaveBeenCalledTimes(1);
});
it("rejects incomplete pagination instead of looping", async () => {
  await expect(inventoryPages(vi.fn().mockResolvedValue({ success: true, data: { items: [], totalCount: 1 } }), "")).rejects.toThrow("changed while loading");
});
it("provides accessible route and lot skeletons", () => {
  for (const compact of [true, false]) {
    const html = renderToStaticMarkup(<InventorySkeleton compact={compact} />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Loading Inventory"');
    expect(html).toContain('animate-pulse');
  }
});

