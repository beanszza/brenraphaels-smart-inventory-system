import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProductionLossDetailView from "@/components/production/ProductionLossDetailView";
import type { LossReport } from "@/components/production/types";

const FILE = "11111111-1111-4111-8111-111111111111";

const state = vi.hoisted(() => ({
  writes: [] as Array<{ model: string; op: string; data: Record<string, unknown> }>,
}));

vi.mock("@/lib/portal/staff", () => ({
  requireAnyModule: vi.fn(async () => ({
    username: "head.cook",
    name: "Bianca Dela Pena",
    role: "Head Cook",
  })),
}));

vi.mock("@/lib/production/notify", () => ({
  notifyApprovalRequested: vi.fn(async () => {}),
}));

vi.mock("@/lib/production/fg-location", () => ({
  resolveFinishedGoodsLocation: vi.fn(async () => ({ LocationId: 4, LocationName: "Finished Goods" })),
}));

vi.mock("@/lib/audit", () => ({
  auditVersion: () => "v1",
  recordAuditEvent: vi.fn(async () => {}),
}));

vi.mock("@/lib/production/mutate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/production/mutate")>();
  const tx = {
    productionBatches: {
      findUnique: vi.fn(async () => ({
        BatchId: 10,
        BatchNumber: "BTH-UJH-20261209-0001",
        ProdReqId: 20,
        ProductId: 5,
        EstimatedQuantity: 100,
        UnitCost: 50,
        Status: "Packaging",
        ImageUrl: FILE,
        FgLotId: null,
        Notes: "",
        FinishedProducts: { ItemId: 50, Items: { ItemName: "Ube Jam Havanero", UomId: 1 } },
        ProductionRequests: { ProdReqId: 20, ReqNumber: "PRQ-20261209-0001", Quantity: 100 },
      })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "productionBatches", op: "update", data });
        return { BatchId: 10, ...data };
      }),
    },
    productionRequests: {
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "productionRequests", op: "update", data });
        return data;
      }),
    },
    documentSequences: {
      upsert: vi.fn(async () => ({ LastNumber: 1 })),
    },
    inventoryLots: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "inventoryLots", op: "create", data });
        return { LotId: 77, ...data };
      }),
    },
    lossReports: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "lossReports", op: "create", data });
        return { LossReportId: 99, ...data };
      }),
    },
  };
  return {
    ...actual,
    mutate: async (_staff: unknown, fn: (txArg: typeof tx) => Promise<{ result?: unknown }>) => {
      const outcome = await fn(tx);
      return outcome?.result ?? outcome;
    },
  };
});

import { packageBatch } from "@/app/actions/production/batch-packaging";

describe("Production Loss Reports", () => {
  beforeEach(() => {
    state.writes = [];
  });

  it("automatically creates a packaging shortfall LossReport when packed < proposed (100 -> 98)", async () => {
    const res = await packageBatch(10, {
      finalQuantity: 98,
      expiryDate: "2027-06-01",
      proofImageUrl: FILE,
      notes: "2 jars cracked during sealing",
    });

    expect(res.success).toBe(true);
    expect(res.data?.shortfallQuantity).toBe(2);
    expect(res.data?.lossReportNumber).toMatch(/^LR-PKG-\d{8}-0001$/);

    const lossWrite = state.writes.find((w) => w.model === "lossReports" && w.op === "create");
    expect(lossWrite).toBeDefined();
    expect(lossWrite?.data.LostQuantity).toBe(2);
    expect(lossWrite?.data.LotId).toBe(77);
    expect(lossWrite?.data.LossCategory).toBe("Packaging Shortfall");
  });

  it("does not create a packaging LossReport when packed meets proposed (100 -> 100)", async () => {
    const res = await packageBatch(10, {
      finalQuantity: 100,
      expiryDate: "2027-06-01",
      proofImageUrl: FILE,
    });

    expect(res.success).toBe(true);
    expect(res.data?.shortfallQuantity).toBe(0);
    expect(res.data?.lossReportNumber).toBeNull();
    expect(state.writes.find((w) => w.model === "lossReports")).toBeUndefined();
  });

  it("renders ProductionLossDetailView with batch, lot, ingredients, date/time, export button, and NO pricing", () => {
    const sample: LossReport = {
      lossReportId: 99,
      lossId: "LR-PKG-20261209-0001",
      batchId: 10,
      batchNumber: "BTH-UJH-20261209-0001",
      reqNumber: "PRQ-20261209-0001",
      fgLotCode: "UJH-261209-01",
      productName: "Ube Jam Havanero",
      variant: "250g Jar",
      recipeName: "Ube Jam Standard",
      yieldUom: "PCS",
      sourceType: "Packaging Shortfall",
      targetYield: 100,
      actualPacked: 98,
      acceptedQty: null,
      lostQuantity: 2,
      failureStage: "Packaging",
      date: "2026-12-09T01:45:00.000Z",
      loggedAt: "2026-12-09T01:45:00.000Z",
      productionDate: "2026-12-08T22:00:00.000Z",
      packagedAt: "2026-12-09T01:45:00.000Z",
      rejectionReason: "Packaging Yield Shortfall: Packed 98 of 100 proposed units",
      inspector: "Bianca Dela Pena",
      notes: "2 jars cracked during sealing",
      items: [
        { itemName: "Purple Yam (Ube)", lotNumber: "UBE-261201-01", requiredQuantity: 50, quantity: 50, uom: "kg" },
      ],
    };

    const html = renderToStaticMarkup(
      <ProductionLossDetailView report={sample} onClose={() => {}} />
    );

    expect(html).toContain("LR-PKG-20261209-0001");
    expect(html).toContain("BTH-UJH-20261209-0001");
    expect(html).toContain("UJH-261209-01");
    expect(html).toContain("Purple Yam (Ube)");
    expect(html).toContain("UBE-261201-01");
    expect(html).toContain("Export Loss Report");
    expect(html).toContain("Logged Time");
    expect(html).not.toContain("₱");
    expect(html).not.toContain("Unit cost");
    expect(html).not.toContain("Total cost");
    expect(html).not.toContain("Estimated Financial Loss");
  });
});
