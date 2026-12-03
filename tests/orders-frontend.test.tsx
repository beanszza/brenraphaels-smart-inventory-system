import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allPages, resultData } from "@/lib/orders/screen-data";
import { loadProcurementScreen, requisitionSupplies, procurementRecipes } from "@/app/actions/orders/screens";
import { supplierItemsByItem, supplierItemsBySupplier } from "@/app/actions/orders/catalog";
import { PRTab } from "@/components/orders-procurement/pr/PRTab";
import { PRDetailsModal, PRDetailsView } from "@/components/orders-procurement/pr/PRDetailsModal";
import { CreatePRModal, CreatePRForm } from "@/components/orders-procurement/pr/CreatePRForm";
import { POTab } from "@/components/orders-procurement/po/POTab";
import { DeliveryTab } from "@/components/orders-procurement/delivery/DeliveryTab";
import type { PurchaseRequisition, PurchaseOrderPO, Delivery } from "@/components/orders-procurement/types";

const fake = vi.hoisted(() => ({ guard: vi.fn(), items: vi.fn(), recipes: vi.fn(), catalog: vi.fn(),
  requisitions: vi.fn(), orders: vi.fn(), deliveries: vi.fn() }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: fake.guard }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  items: { findMany: fake.items }, recipes: { findMany: fake.recipes }, supplierItems: { findMany: fake.catalog },
} }));
vi.mock("@/app/actions/orders/requisitions", () => ({ listRequisitions: fake.requisitions }));
vi.mock("@/app/actions/orders/orders", () => ({ listOrders: fake.orders }));
vi.mock("@/app/actions/orders/deliveries", () => ({ listDeliveries: fake.deliveries }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/context/StaffContext", () => ({ useStaff: () => ({ name: "Staff", username: "staff" }) }));
vi.mock("@/lib/orders/client", () => ({ procurement: {} }));
vi.mock("@/components/resources-suppliers/ModalWrapper", () => ({
  default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
}));

beforeEach(() => { vi.clearAllMocks(); fake.guard.mockResolvedValue({ username: "staff" }); });

describe("complete procurement lists", () => {
  it("keeps records beyond the API's 100-row page limit", async () => {
    const rows = Array.from({ length: 251 }, (_, id) => ({ id }));
    const result = await allPages(async query => {
      const page = Number(new URLSearchParams(query).get("page"));
      return { success: true, data: { items: rows.slice((page - 1) * 100, page * 100), totalCount: rows.length, pageSize: 100 } };
    });
    expect(result).toEqual(rows);
  });
  it("refuses a failed page instead of presenting a partial list", async () => {
    await expect(allPages(async query => new URLSearchParams(query).get("page") === "1"
      ? { success: true, data: { items: [1], totalCount: 101, pageSize: 100 } }
      : { success: false })).rejects.toThrow("could not be loaded");
    expect(() => resultData({ success: false, message: "private database detail" })).toThrow("Procurement data could not be loaded");
  });
});

for (const outcome of ["denied", "invalid session", "Portal unavailable"]) {
  it(`does not read data when access is ${outcome}`, async () => {
    fake.guard.mockRejectedValue(new Error(outcome));
    for (const read of [loadProcurementScreen, requisitionSupplies, procurementRecipes,
      () => supplierItemsByItem(1), () => supplierItemsBySupplier(1)]) {
      await expect(read()).rejects.toThrow(outcome);
    }
    expect(fake.items).not.toHaveBeenCalled();
    expect(fake.catalog).not.toHaveBeenCalled();
    expect(fake.recipes).not.toHaveBeenCalled();
    expect(fake.requisitions).not.toHaveBeenCalled();
  });
}

it("shows aggregated stock to Staff holding only procurement", async () => {
  fake.items.mockResolvedValue([{ ItemId: 5, ItemCode: "SPL-5", ItemName: "Flour", StockUomId: 2,
    Category: { CategoryName: "Ingredient" }, Uom: { Abbreviation: "kg" },
    Inventories: [{ CurrentStock: "2.5" }, { CurrentStock: "1.5" }] }]);
  expect(resultData(await requisitionSupplies())).toEqual([{ itemId: 5, itemCode: "SPL-5", itemName: "Flour",
    purchaseUomId: 2, uomName: "kg", currentStock: 4 }]);
  expect(fake.guard).toHaveBeenCalledWith("Orders & Procurement");
});

it("renders the server's rows before effects or client requests run", () => {
  const pr = { prId: 1, prNumber: "PR-SERVER", requestDate: "2026-10-24", requestedBy: "staff", department: "Inventory", status: "Draft", items: [] } as unknown as PurchaseRequisition;
  const po = { poId: 1, poNumber: "PO-SERVER", orderDate: "2026-10-24", supplierName: "Supplier", status: "Draft", items: [] } as unknown as PurchaseOrderPO;
  const delivery = { deliveryId: 1, deliveryNumber: "DEL-SERVER", supplierName: "Supplier", status: "Scheduled", items: [] } as unknown as Delivery;
  expect(renderToStaticMarkup(<PRTab initialRequisitions={[pr]} />)).toContain("PR-SERVER");
  expect(renderToStaticMarkup(<POTab initialOrders={[po]} />)).toContain("PO-SERVER");
  expect(renderToStaticMarkup(<DeliveryTab initialDeliveries={[delivery]} />)).toContain("DEL-SERVER");
});

it("shows backend approval and delivery statuses in the matching tabs", () => {
  const po = { poId: 1, poNumber: "PO-PENDING", orderDate: "2026-10-24", supplierName: "Supplier", status: "PendingApproval", items: [] } as unknown as PurchaseOrderPO;
  const html = renderToStaticMarkup(<POTab initialOrders={[po]} />);
  expect(html).toContain("PO-PENDING");
  expect(html).toContain("Pending Approval");
  expect(html).not.toContain(">PendingApproval<");
});

it("removes Converted to PO tab, sorts High priority PRs on top, and exposes Export only on Approved PRs", () => {
  const lowPr = {
    prId: 10, prNumber: "PR-LOW", requestDate: "2026-10-24", requiredDate: "2026-11-01",
    requestedBy: "staff", department: "Inventory", status: "Approved", priority: "Low",
    purpose: "Stock Replenishment", requestType: "Stock Replenishment", items: [],
  } as unknown as PurchaseRequisition;
  const highPr = {
    prId: 2, prNumber: "PR-HIGH", requestDate: "2026-10-20", requiredDate: "2026-11-01",
    requestedBy: "staff", department: "Inventory", status: "Approved", priority: "High",
    purpose: "Stock Replenishment", requestType: "Stock Replenishment", items: [],
  } as unknown as PurchaseRequisition;

  const tabHtml = renderToStaticMarkup(<PRTab initialRequisitions={[lowPr, highPr]} />);
  expect(tabHtml).not.toContain("Converted to PO");
  expect(tabHtml.indexOf("PR-HIGH")).toBeLessThan(tabHtml.indexOf("PR-LOW"));

  const approvedViewHtml = renderToStaticMarkup(
    <PRDetailsView pr={highPr} onClose={() => {}} onCancel={() => {}} onCreatePo={() => {}} />
  );
  expect(approvedViewHtml).not.toContain("Purchase requisitions");
  expect(approvedViewHtml).toContain("Requisition details");
  expect(approvedViewHtml).toContain("Requisition summary");
  expect(approvedViewHtml).toContain("Close");
  expect(approvedViewHtml).toContain("Export");
  expect(approvedViewHtml).toContain("Create Purchase Order");
  expect(approvedViewHtml.indexOf(">Close<")).toBeLessThan(approvedViewHtml.indexOf("Requisition details"));
  expect(approvedViewHtml.indexOf("Create Purchase Order")).toBeLessThan(approvedViewHtml.indexOf("Requisition details"));
  expect(approvedViewHtml).not.toContain("Cancel Requisition");

  const pendingPr = { ...highPr, status: "Pending Approval" } as unknown as PurchaseRequisition;
  const staffPendingViewHtml = renderToStaticMarkup(
    <PRDetailsView pr={pendingPr} isAdmin={false} onClose={() => {}} onCancel={() => {}} />
  );
  expect(staffPendingViewHtml).not.toContain("Purchase requisitions");
  expect(staffPendingViewHtml).not.toContain(">Export<");
  expect(staffPendingViewHtml).toContain("Close");
  expect(staffPendingViewHtml).toContain("Cancel Requisition");
  expect(staffPendingViewHtml.indexOf(">Close<")).toBeLessThan(staffPendingViewHtml.indexOf("Requisition details"));
  expect(staffPendingViewHtml.indexOf("Cancel Requisition")).toBeLessThan(staffPendingViewHtml.indexOf("Requisition details"));

  const pendingViewHtml = renderToStaticMarkup(
    <PRDetailsView pr={pendingPr} isAdmin onClose={() => {}} onApprove={() => {}} onReject={() => {}} onReturn={() => {}} onCancel={() => {}} />
  );
  expect(pendingViewHtml).not.toContain(">Export<");
  expect(pendingViewHtml).not.toContain("Cancel Requisition");
  expect(pendingViewHtml).toContain("Approve");
  expect(pendingViewHtml).toContain("Return for Revision");
  expect(pendingViewHtml).toContain("Reject");

  const closedPr = { ...highPr, status: "Closed", isFullyConvertedToPo: true } as unknown as PurchaseRequisition;
  const closedModalHtml = renderToStaticMarkup(
    <PRDetailsModal pr={closedPr} onClose={() => {}} onCreatePo={() => {}} />
  );
  expect(closedModalHtml).not.toContain(">Export<");
  expect(closedModalHtml).not.toContain("Create Purchase Order");

  const convertedPr = { ...highPr, status: "Approved", isFullyConvertedToPo: true } as unknown as PurchaseRequisition;
  const convertedModalHtml = renderToStaticMarkup(
    <PRDetailsModal pr={convertedPr} onClose={() => {}} onCreatePo={() => {}} />
  );
  expect(convertedModalHtml).toContain("Export");
  expect(convertedModalHtml).not.toContain("Create Purchase Order");
});

it("renders Low/Medium/High priority options and custom Other purpose input (50-char limit) in CreatePRModal", () => {
  const html = renderToStaticMarkup(
    <CreatePRModal
      open
      initialSupplies={[]}
      initialData={{
        prId: 1, prNumber: "PR-1", department: "Inventory", requestedBy: "Staff",
        requestDate: "2026-11-01", requiredDate: "2026-11-10", status: "Draft",
        requestType: "Custom rush request", purpose: "Custom rush request", priority: "Normal", items: [],
      }}
      onClose={() => {}}
    />
  );
  expect(html).toContain('<option value="Low">Low</option>');
  expect(html).toMatch(/<option value="Medium"[^>]*>Medium<\/option>/);
  expect(html).toContain('<option value="High">High</option>');
  expect(html).not.toContain('<option value="Normal">');
  expect(html).not.toContain('<option value="Urgent">');
  expect(html).toContain("Custom rush request");
  expect(html).toContain("19/50");
});

it("renders remodeled full-page CreatePRForm with all PR fields and Requisition summary card", () => {
  const html = renderToStaticMarkup(
    <CreatePRForm
      initialSupplies={[
        {
          itemId: 1,
          itemCode: "SPL-2026-0001",
          itemName: "Purple yam (ube)",
          uomName: "kg",
          currentStock: 12,
          purchaseUomId: 1,
        },
      ]}
      initialData={{
        prId: 7,
        prNumber: "PR-2026-0018",
        department: "Inventory",
        requestedBy: "Vince Neil Madeja",
        requestDate: "2026-11-23",
        requiredDate: "2026-11-30",
        status: "Draft",
        requestType: "Stock Replenishment",
        purpose: "Stock Replenishment",
        priority: "High",
        notes: "Restock note",
        items: [
          {
            prItemId: 0,
            itemId: 1,
            itemCode: "SPL-2026-0001",
            itemName: "Purple yam (ube)",
            uomName: "kg",
            actualInventory: 12,
            requestedQuantity: 50,
          },
        ],
      }}
    />
  );

  expect(html).not.toContain("Purchase requisitions");
  expect(html).toContain("New purchase requisition");
  expect(html).toContain("Requisition details");
  expect(html).toContain("Requested items");
  expect(html).toContain("Requisition summary");
  expect(html).toContain("PR-2026-0018");
  expect(html).toContain("Purple yam (ube)");
  expect(html).toContain("SPL-2026-0001");
  expect(html).toContain("Cancel");
  expect(html).toContain("Save as Draft");
  expect(html).toContain("Submit for Approval");
  expect(html.indexOf("Submit for Approval")).toBeLessThan(html.indexOf("Requisition details"));
  expect(html).toContain("1 item");
});
