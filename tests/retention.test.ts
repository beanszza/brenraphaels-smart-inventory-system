/// <reference types="vite/client" />
import { beforeEach, describe, expect, it, vi } from "vitest";
import { packageBatch } from "@/app/actions/production/batch-packaging";
import { commitBatchInventory } from "@/app/actions/production/batch-add-to-inventory";
import { listRetentionInventory } from "@/app/actions/inventory/retention";
import { suggestLots } from "@/app/actions/stock-transfer/lot-suggestions";
import {
  getWriteOffFormData,
  createWriteOff,
  rejectWriteOff,
  cancelWriteOff,
  removeWriteOffFromInventory,
} from "@/app/actions/inventory/write-offs";

const FILE = "3f2b8c1e-5a4d-4c6e-9b7a-1d2e3f4a5b6c";

const state = vi.hoisted(() => ({
  role: "IMS Manager",
  username: "2026-VM-007",
  batchStatus: "Packaging",
  batchRetention: 5,
  batchFinalQty: 100,
  qaAcceptedQty: 100,
  fgLotId: 10 as number | null,
  lot: {
    LotId: 10,
    LotCode: "UHT-261208-01",
    ItemId: 50,
    LocationId: 1,
    UomId: 1,
    UnitCost: 100,
    Status: "Available",
    QuantityReceived: 100,
    QuantityRemaining: 95,
    ReservedQuantity: 0,
    RetentionQuantity: 5,
    RetentionReservedQuantity: 0,
    ExpiryDate: new Date("2027-06-01"),
    ManufactureDate: new Date("2026-12-08"),
    ReceivedDate: new Date("2026-12-08"),
  },
  currentStock: 20,
  swoStatus: "Pending Approval",
  swoItemType: "Retention",
  swoQty: 5,
  writes: [] as Array<{ model: string; op: string; data: Record<string, unknown> }>,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/inventory/ensure-tables", () => ({
  ensureStockWriteOffTables: vi.fn(async () => {}),
}));
vi.mock("@/lib/portal/staff", () => ({
  requireModule: vi.fn(async () => ({
    id: "staff-1",
    username: state.username,
    name: state.role,
    role: state.role,
    modules: ["Inventory", "Production & Quality", "Stock Transfer"],
  })),
  requireAnyModule: vi.fn(async () => ({
    id: "staff-1",
    username: "2026-BD-009",
    name: "Head Cook",
    role: state.role,
    modules: ["Inventory", "Production & Quality", "Stock Transfer"],
  })),
}));
vi.mock("@/lib/gateway/audit", () => ({
  WRITE_TIMEOUT_MS: 3000,
  gatewayPort: { writeAudit: vi.fn(async () => {}) },
}));
vi.mock("@/lib/gateway/notifications", () => ({
  SEND_TIMEOUT_MS: 3000,
  notificationGateway: { send: vi.fn(async () => {}) },
}));
vi.mock("@/lib/production/notify", () => ({
  notifyApprovalRequested: vi.fn(async () => {}),
}));
vi.mock("@/lib/inventory/notify", () => ({
  notifyWriteOffApprovalRequested: vi.fn(async () => {}),
  notifyWriteOffRequester: vi.fn(async () => {}),
}));
vi.mock("@/lib/shop/stock-events", () => ({
  afterStockChange: vi.fn(async () => {}),
}));

vi.mock("@/lib/prisma", () => {
  const item = {
    ItemId: 50,
    ItemCode: "FP-UHT-200",
    ItemName: "Ube Halaya Tidbits",
    IsActive: true,
    UomId: 1,
    StockUomId: 1,
    Category: { CategoryId: 3, CategoryName: "Finished Goods", HasExpiry: true },
    Uom: { UomId: 1, Name: "Pieces", Abbreviation: "pcs" },
    UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: { UomId: 1, Name: "Pieces", Abbreviation: "pcs" },
    FinishedProducts: [{ ProductId: 7, ItemId: 50, Variant: "200g", Sku: "UHT-200G" }],
  };
  const fp = {
    ProductId: 7,
    ItemId: 50,
    Variant: "200g",
    Sku: "UHT-200G",
    SellingPrice: 150,
    Items: item,
  };
  const location = {
    LocationId: 1,
    LocationName: "Finished Goods Warehouse",
    LocationType: "Finished Goods",
    IsActive: true,
    IsSystemLocation: true,
  };

  const makeLotWithRelations = () => ({
    ...state.lot,
    Items: item,
    Locations: location,
    UnitOfMeasures: item.Uom,
    ProductionBatches: [
      {
        BatchId: 1,
        BatchNumber: "BTH-UHT-20261208-01",
        ProductId: 7,
        FinishedProducts: { ProductId: 7, Variant: "200g", Sku: "UHT-200G" },
      },
    ],
  });

  const makeSwo = (overrides: Record<string, unknown> = {}) => ({
    WriteOffId: 99,
    SwoNumber: "SWO-2026-0001",
    Status: state.swoStatus,
    RequestedBy: "2026-VM-007",
    RequestedByName: "IMS Manager",
    RequestedAt: new Date("2026-12-08"),
    GeneralRemarks: null,
    ApprovedBy: null,
    ApprovedByName: null,
    ApprovedAt: null,
    ApprovalNotes: null,
    RejectedBy: null,
    RejectedByName: null,
    RejectedAt: null,
    RejectionReason: null,
    CancelledBy: null,
    CancelledByName: null,
    CancelledAt: null,
    CancelReason: null,
    RemovedBy: null,
    RemovedByName: null,
    RemovedAt: null,
    TotalValue: 0,
    UpdatedAt: new Date("2026-12-08"),
    StockWriteOffItems: [
      {
        WriteOffItemId: 1,
        WriteOffId: 99,
        ItemId: 50,
        ProductId: 7,
        ItemType: state.swoItemType,
        ItemName: "Ube Halaya Tidbits",
        ItemCode: "UHT-200G",
        VariantName: "200g",
        UomId: 1,
        UomName: "pcs",
        HasExpiry: true,
        StockWriteOffLines: [
          {
            LineId: 1,
            WriteOffItemId: 1,
            LotId: 10,
            LotCode: state.lot.LotCode,
            ExpiryDate: state.lot.ExpiryDate,
            AvailableBefore: state.lot.RetentionQuantity,
            Quantity: state.swoQty,
            UnitCost: 0,
            Reason: "Expired",
            ReasonOther: null,
            Disposition: "Disposed",
            DispositionOther: null,
            Remarks: "Expired QA retention sample",
            LedgerId: null,
          },
        ],
        StockWriteOffPhotos: [],
      },
    ],
    ...overrides,
  });

  const db = {
    productionBatches: {
      findUnique: async () => ({
        BatchId: 1,
        BatchNumber: "BTH-UHT-20261208-01",
        ProductId: 7,
        ProdReqId: 1,
        EstimatedQuantity: 100,
        ActualQuantity: state.batchFinalQty,
        FinalQuantity: state.batchFinalQty,
        RetentionQuantity: state.batchRetention,
        Status: state.batchStatus,
        Stage: state.batchStatus,
        CurrentStage: state.batchStatus,
        ImageUrl: FILE,
        FgLotId: state.fgLotId,
        UnitCost: 100,
        Notes: "",
        ExpiryDate: new Date("2027-06-01"),
        FinishedProducts: fp,
        ProductionRequests: { ProdReqId: 1, Quantity: 100 },
        InventoryLots: state.fgLotId ? { ...state.lot } : null,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "productionBatches", op: "update", data });
        return { BatchId: 1, BatchNumber: "BTH-UHT-20261208-01", ...data };
      },
    },
    productionRequests: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "productionRequests", op: "update", data });
        return { ProdReqId: 1, ...data };
      },
    },
    qualityInspections: {
      findFirst: async () => ({
        InspectionId: 1,
        TotalAcceptedQuantity: state.qaAcceptedQty,
      }),
    },
    finishedProducts: {
      findUnique: async () => fp,
    },
    locations: {
      findFirst: async () => location,
      findUnique: async () => location,
      findMany: async () => [location],
    },
    categories: {
      findMany: async () => [{ CategoryId: 3, CategoryName: "Finished Goods", HasExpiry: true, Description: "" }],
    },
    documentSequences: {
      findUnique: async () => ({ LastNumber: 0 }),
      upsert: async () => ({ LastNumber: 1 }),
    },
    inventoryLots: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "inventoryLots", op: "create", data });
        return { LotId: 10, ...data };
      },
      findUnique: async () => makeLotWithRelations(),
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        // Respect RetentionQuantity > 0 or QuantityRemaining > 0 filters
        if (where && "RetentionQuantity" in where && state.lot.RetentionQuantity <= 0) {
          return [];
        }
        if (where && "QuantityRemaining" in where && state.lot.QuantityRemaining <= 0) {
          return [];
        }
        return [makeLotWithRelations()];
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "inventoryLots", op: "update", data });
        if (typeof data.QuantityRemaining === "number") state.lot.QuantityRemaining = data.QuantityRemaining;
        if (typeof data.RetentionQuantity === "number") state.lot.RetentionQuantity = data.RetentionQuantity;
        if (typeof data.RetentionReservedQuantity === "number") {
          state.lot.RetentionReservedQuantity = data.RetentionReservedQuantity;
        } else if (data.RetentionReservedQuantity && typeof data.RetentionReservedQuantity === "object") {
          const op = data.RetentionReservedQuantity as { increment?: number; decrement?: number };
          if (op.increment) state.lot.RetentionReservedQuantity += op.increment;
          if (op.decrement) state.lot.RetentionReservedQuantity -= op.decrement;
        }
        if (data.ReservedQuantity && typeof data.ReservedQuantity === "object") {
          const op = data.ReservedQuantity as { increment?: number; decrement?: number };
          if (op.increment) state.lot.ReservedQuantity += op.increment;
          if (op.decrement) state.lot.ReservedQuantity -= op.decrement;
        }
        if (typeof data.Status === "string") state.lot.Status = data.Status;
        return makeLotWithRelations();
      },
    },
    inventories: {
      findFirst: async () => ({ InventoryId: 1, ItemId: 50, LocationId: 1, CurrentStock: state.currentStock }),
      findUnique: async () => ({ InventoryId: 1, ItemId: 50, LocationId: 1, CurrentStock: state.currentStock }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "inventories", op: "update", data });
        if (typeof data.CurrentStock === "number") {
          state.currentStock = data.CurrentStock;
        } else if (data.CurrentStock && typeof data.CurrentStock === "object") {
          const op = data.CurrentStock as { increment?: number };
          if (op.increment) state.currentStock += op.increment;
        }
        return { InventoryId: 1, CurrentStock: state.currentStock };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "inventories", op: "create", data });
        return { InventoryId: 1, ...data };
      },
    },
    stockLedgers: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "stockLedgers", op: "create", data });
        return { LedgerId: BigInt(101), ...data };
      },
    },
    stockWriteOffs: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "stockWriteOffs", op: "create", data });
        return makeSwo({ Status: "Pending Approval" });
      },
      findUnique: async () => makeSwo(),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "stockWriteOffs", op: "update", data });
        return makeSwo({ Status: data.Status as string });
      },
    },
    knownStaff: {
      findMany: async () => [],
    },
    stockWriteOffLines: {
      groupBy: async () => [],
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push({ model: "stockWriteOffLines", op: "update", data });
        return { LineId: 1, ...data };
      },
    },
    $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db),
  };

  return { prisma: db };
});

describe("Production Retention Samples", () => {
  beforeEach(() => {
    state.role = "IMS Manager";
    state.username = "2026-VM-007";
    state.batchStatus = "Packaging";
    state.batchRetention = 5;
    state.batchFinalQty = 100;
    state.qaAcceptedQty = 100;
    state.fgLotId = null;
    state.currentStock = 20;
    state.swoStatus = "Pending Approval";
    state.swoItemType = "Retention";
    state.swoQty = 5;
    state.lot = {
      LotId: 10,
      LotCode: "UHT-261208-01",
      ItemId: 50,
      LocationId: 1,
      UomId: 1,
      UnitCost: 100,
      Status: "Available",
      QuantityReceived: 100,
      QuantityRemaining: 95,
      ReservedQuantity: 0,
      RetentionQuantity: 5,
      RetentionReservedQuantity: 0,
      ExpiryDate: new Date("2027-06-01"),
      ManufactureDate: new Date("2026-12-08"),
      ReceivedDate: new Date("2026-12-08"),
    };
    state.writes = [];
  });

  it("packages with optional retention=5 while keeping FinalQuantity=100 for QA", async () => {
    const res = await packageBatch(1, {
      expiryDate: "2027-06-01",
      proofImageUrl: FILE,
      finalQuantity: 100,
      retentionQuantity: 5,
    });
    expect(res.success).toBe(true);
    const batchUpdate = state.writes.find((w) => w.model === "productionBatches" && w.op === "update");
    expect(batchUpdate?.data.FinalQuantity).toBe(100);
    expect(batchUpdate?.data.RetentionQuantity).toBe(5);
  });

  it("packages cleanly when retention is omitted or 0", async () => {
    const res = await packageBatch(1, {
      expiryDate: "2027-06-01",
      proofImageUrl: FILE,
      finalQuantity: 100,
    });
    expect(res.success).toBe(true);
    const batchUpdate = state.writes.find((w) => w.model === "productionBatches" && w.op === "update");
    expect(batchUpdate?.data.RetentionQuantity).toBe(0);
  });

  it("refuses retention greater than final packed quantity or non-integer", async () => {
    const tooHigh = await packageBatch(1, {
      expiryDate: "2027-06-01",
      proofImageUrl: FILE,
      finalQuantity: 100,
      retentionQuantity: 101,
    });
    expect(tooHigh.success).toBe(false);

    const decimal = await packageBatch(1, {
      expiryDate: "2027-06-01",
      proofImageUrl: FILE,
      finalQuantity: 100,
      retentionQuantity: 2.5,
    });
    expect(decimal.success).toBe(false);
  });

  it("stock-in splits 100 accepted into 95 sellable inventory and 5 retention on the same lot", async () => {
    state.batchStatus = "For Stock-in";
    state.fgLotId = 10;
    state.qaAcceptedQty = 100;
    state.batchRetention = 5;
    state.currentStock = 20;

    const res = await commitBatchInventory(1, {});
    expect(res.success).toBe(true);
    // Sellable lot gets 95, Retention gets 5
    expect(state.lot.QuantityRemaining).toBe(95);
    expect(state.lot.RetentionQuantity).toBe(5);
    // Aggregate CurrentStock increments by 95 ONLY (20 + 95 = 115, NOT 120)
    expect(state.currentStock).toBe(115);
    // Ledger writes both IN (95) and RETENTION (5)
    const ledgers = state.writes.filter((w) => w.model === "stockLedgers");
    expect(ledgers.find((l) => l.data.MovementType === "IN")?.data.Quantity).toBe(95);
    expect(ledgers.find((l) => l.data.MovementType === "RETENTION")?.data.Quantity).toBe(5);
  });

  it("caps retention at QA accepted quantity and never adds to CurrentStock when sellable is 0", async () => {
    state.batchStatus = "For Stock-in";
    state.fgLotId = 10;
    state.qaAcceptedQty = 3;
    state.batchRetention = 5;
    state.currentStock = 20;

    const res = await commitBatchInventory(1, {});
    expect(res.success).toBe(true);
    expect(state.lot.QuantityRemaining).toBe(0);
    expect(state.lot.RetentionQuantity).toBe(3);
    expect(state.lot.Status).toBe("Depleted");
    expect(state.currentStock).toBe(20); // Untouched!
  });

  it("stock transfer suggestLots NEVER includes retention units", async () => {
    state.lot.QuantityRemaining = 95;
    state.lot.RetentionQuantity = 5;

    const res = await suggestLots("productId=7&quantity=100");
    expect(res.success).toBe(true);
    const body = res.data as { totalAvailable: number; isSufficient: boolean; suggestedLots: Array<{ allocatedQuantity: number }> };
    expect(body.totalAvailable).toBe(95);
    expect(body.isSufficient).toBe(false);
    expect(body.suggestedLots[0].allocatedQuantity).toBe(95);
  });

  it("listRetentionInventory shows retention lots even when sellable stock is Depleted (0)", async () => {
    state.lot.QuantityRemaining = 0;
    state.lot.Status = "Depleted";
    state.lot.RetentionQuantity = 5;
    state.lot.RetentionReservedQuantity = 2;

    const res = await listRetentionInventory();
    expect(res.success).toBe(true);
    const body = res.data as { products: Array<{ totalRetentionQuantity: number; lots: Array<{ lotCode: string; availableRetentionQuantity: number }> }> };
    expect(body.products).toHaveLength(1);
    expect(body.products[0].totalRetentionQuantity).toBe(5);
    expect(body.products[0].lots[0].lotCode).toBe("UHT-261208-01");
    expect(body.products[0].lots[0].availableRetentionQuantity).toBe(3);
  });

  it("SWO for Retention reserves, releases on cancel/reject, and removes ONLY retention without touching actual inventory", async () => {
    state.lot.QuantityRemaining = 95;
    state.lot.ReservedQuantity = 0;
    state.lot.RetentionQuantity = 5;
    state.lot.RetentionReservedQuantity = 0;
    state.currentStock = 95;

    // 1. Form data exposes Retention category
    const formRes = await getWriteOffFormData();
    expect(formRes.success).toBe(true);
    const formBody = formRes.data as { itemTypes: Array<{ name: string }>; items: Array<{ itemType: string; lots: Array<{ availableQuantity: number }> }> };
    expect(formBody.itemTypes.some((t) => t.name === "Retention")).toBe(true);
    const retItem = formBody.items.find((i) => i.itemType === "Retention");
    expect(retItem?.lots[0].availableQuantity).toBe(5);

    // 2. Create Retention SWO for 5 -> reserves RetentionReservedQuantity ONLY
    const createRes = await createWriteOff({
      items: [
        {
          itemType: "Retention",
          itemId: 50,
          productId: 7,
          lots: [
            {
              lotId: 10,
              quantity: 5,
              reason: "Expired",
              disposition: "Disposal / Destruction",
              remarks: "Expired QA retention sample",
            },
          ],
        },
      ],
    });
    expect(createRes.success).toBe(true);
    expect(state.lot.RetentionReservedQuantity).toBe(5);
    expect(state.lot.ReservedQuantity).toBe(0); // Sellable stock NOT reserved!
    expect(state.lot.QuantityRemaining).toBe(95);

    // 3. Cancel releases RetentionReservedQuantity
    const cancelRes = await cancelWriteOff(99, "Testing cancel");
    expect(cancelRes.success).toBe(true);
    expect(state.lot.RetentionReservedQuantity).toBe(0);

    // 4. Reject (as Admin) releases RetentionReservedQuantity
    state.lot.RetentionReservedQuantity = 5;
    state.role = "Admin";
    state.username = "2026-ADMIN-001";
    const rejectRes = await rejectWriteOff(99, "Testing reject");
    expect(rejectRes.success).toBe(true);
    expect(state.lot.RetentionReservedQuantity).toBe(0);

    // 5. Remove approved Retention SWO (as IMS Manager) decrements RetentionQuantity ONLY
    state.role = "IMS Manager";
    state.username = "2026-VM-007";
    state.swoStatus = "Approved";
    state.lot.RetentionReservedQuantity = 5;
    const removeRes = await removeWriteOffFromInventory(99);
    expect(removeRes.success).toBe(true);
    expect(state.lot.RetentionQuantity).toBe(0);
    expect(state.lot.RetentionReservedQuantity).toBe(0);
    expect(state.lot.QuantityRemaining).toBe(95); // Sellable stock untouched!
    expect(state.currentStock).toBe(95); // Aggregate CurrentStock untouched!
    const retLedger = state.writes.find(
      (w) => w.model === "stockLedgers" && w.data.MovementType === "RETENTION_WRITE_OFF"
    );
    expect(retLedger?.data.Quantity).toBe(-5);
  });
});
