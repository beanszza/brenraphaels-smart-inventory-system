import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { startShopDatabase } from "./shop-database";

const audit = vi.hoisted(() => ({ events: [] as unknown[] }));
vi.mock("@/lib/gateway/audit", () => ({
  WRITE_TIMEOUT_MS: 3000,
  gatewayPort: { writeAudit: async (event: unknown) => { audit.events.push(event); } },
}));
vi.mock("@/lib/notifications", () => ({ notifyModule: vi.fn(async () => {}) }));

let db: Awaited<ReturnType<typeof startShopDatabase>>;
let prisma: PrismaClient;
let lots: typeof import("@/app/api/shop/lots/route");
let writeOffs: typeof import("@/app/api/shop/write-offs/route");
let stock: typeof import("@/app/api/shop/stock/route");
const key = "shop-test-key-at-least-thirty-two-characters";
const check = (query: string, credential = key) => lots.GET(new Request(`https://ims.test/api/shop/lots?${query}`, {
  headers: { Authorization: `Bearer ${credential}` },
}));
const writeOff = (body: unknown, credential = key) => writeOffs.POST(new Request("https://ims.test/api/shop/write-offs", {
  method: "POST", headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
}));
const refund = (lotCode = "UBE-261205-02", extra: Record<string, unknown> = {}) => ({
  sourceRef: "creoms-return:42", requestedByName: "Maria Manager",
  remarks: "Customer Return #42 refunded in CREOMS by Maria Manager.",
  lines: [{ productId: 1, lotCode, quantity: 2, reason: "spoiled", orderLineId: "line-1" }], ...extra,
});

beforeAll(async () => {
  db = await startShopDatabase();
  vi.stubEnv("DATABASE_URL", db.url);
  ({ prisma } = await import("@/lib/prisma"));
  lots = await import("@/app/api/shop/lots/route");
  writeOffs = await import("@/app/api/shop/write-offs/route");
  stock = await import("@/app/api/shop/stock/route");
}, 60_000);
afterAll(async () => { await prisma?.$disconnect(); db?.close(); vi.unstubAllEnvs(); });
beforeEach(async () => {
  vi.stubEnv("IMS_SHOP_API_KEY", key);
  vi.stubEnv("IMS_SHOP_WAREHOUSE_ID", "1");
  audit.events = [];
  await prisma.$executeRawUnsafe('TRUNCATE "Categories", "UnitOfMeasures", "Locations", "ShopStockAuditOutbox", "ShopStockLines", "StockWriteOffs", "DocumentSequences" CASCADE');
  await prisma.categories.create({ data: { CategoryId: 1, CategoryName: "Finished", Description: "" } });
  await prisma.unitOfMeasures.create({ data: { UomId: 1, Name: "Piece", Abbreviation: "pc", Code: "PC" } });
  for (const [id, name] of [[1, "Ube jam"], [2, "Ube halaya"]] as const) {
    await prisma.items.create({ data: { ItemId: id, ItemName: name, UomId: 1, StockUomId: 1, CategoryId: 1, MinStockLevel: 0, MaxStockLevel: 100, IsActive: true } });
  }
  await prisma.locations.create({ data: { LocationId: 1, LocationName: "Warehouse", LocationType: "Warehouse", IsActive: true } });
  await prisma.inventories.create({ data: { ItemId: 1, LocationId: 1, CurrentStock: 8 } });
  await prisma.inventoryLots.create({ data: {
    LotId: 1, LotCode: "UBE-261205-02", ItemId: 1, LocationId: 1, SourceType: "Production", ReceivedDate: new Date("2026-12-05"),
    ExpiryDate: new Date("2027-05-13"), IsExpiryEstimated: false, QuantityReceived: 10, QuantityRemaining: 8, ReservedQuantity: 0,
    UomId: 1, UnitCost: 10, Status: "Active", IsOpeningBalance: false,
  } });
  await prisma.inventoryLots.create({ data: {
    LotId: 2, LotCode: "UBH-261204-01", ItemId: 2, LocationId: 1, SourceType: "Production", ReceivedDate: new Date("2026-12-04"),
    IsExpiryEstimated: false, QuantityReceived: 10, QuantityRemaining: 10, ReservedQuantity: 0, UomId: 1, UnitCost: 10, Status: "Active", IsOpeningBalance: false,
  } });
  await prisma.finishedProducts.create({ data: { ProductId: 1, ItemId: 1, Sku: "UBE-250", Variant: "250g", SellingPrice: 100 } });
  await prisma.finishedProducts.create({ data: { ProductId: 2, ItemId: 2, Sku: "UBH-500", Variant: "500g", SellingPrice: 200 } });
});

it("lets both routes past the Portal session check and refuses calls without the shop key", async () => {
  for (const path of ["/api/shop/lots", "/api/shop/write-offs"]) {
    expect(proxy(new NextRequest(`https://ims.test${path}`)).headers.get("x-middleware-next")).toBe("1");
  }
  expect((await check("code=UBE-261205-02&productId=1", "wrong")).status).toBe(401);
  expect((await writeOff(refund(), "wrong")).status).toBe(401);
});

it("reports whether a lot code exists and holds the returned product Size", async () => {
  expect(await (await check("code=ube-261205-02&productId=1")).json()).toMatchObject({
    lotCode: "UBE-261205-02", found: true, matchesProduct: true, itemName: "Ube jam", variant: "250g",
    expiryDate: "2027-05-13", quantityRemaining: 8,
  });
  expect(await (await check("code=UBH-261204-01&productId=1")).json()).toMatchObject({ found: true, matchesProduct: false });
  expect(await (await check("code=NOPE-1&productId=1")).json()).toEqual({ lotCode: "NOPE-1", found: false, matchesProduct: false });
  expect((await check("code=%3Cscript%3E&productId=1")).status).toBe(400);
});

it("puts the returned units back into the lot and holds them in one Pending Approval write-off, once", async () => {
  const first = await writeOff(refund());
  expect(first.status).toBe(201);
  const { number } = await first.json();
  expect(number).toMatch(/^SWO-\d{4}-0001$/);

  const lot = await prisma.inventoryLots.findUniqueOrThrow({ where: { LotId: 1 } });
  expect([lot.QuantityRemaining.toNumber(), lot.ReservedQuantity.toNumber()]).toEqual([10, 2]);
  const stock = await prisma.inventories.findFirstOrThrow({ where: { ItemId: 1, LocationId: 1 } });
  expect(stock.CurrentStock.toNumber()).toBe(10);
  const swo = await prisma.stockWriteOffs.findUniqueOrThrow({
    where: { SwoNumber: number }, include: { StockWriteOffItems: { include: { StockWriteOffLines: true } } },
  });
  expect(swo).toMatchObject({ Status: "Pending Approval", SourceRef: "creoms-return:42", RequestedBy: "service/creoms", RequestedByName: "Maria Manager" });
  expect(swo.StockWriteOffItems[0]).toMatchObject({ ItemName: "Ube jam", VariantName: "250g", ItemType: "Finished Goods" });
  expect(swo.StockWriteOffItems[0].StockWriteOffLines[0]).toMatchObject({ LotCode: "UBE-261205-02", Reason: "Spoiled", Disposition: "Disposal / Destruction" });
  const ledger = await prisma.stockLedgers.findMany({ where: { LotId: 1 } });
  expect(ledger).toHaveLength(1);
  expect(ledger[0]).toMatchObject({ MovementType: "IN", ReferenceType: "ShopReturn", UserName: "Maria Manager" });
  expect(audit.events).toHaveLength(1);

  const again = await writeOff(refund());
  expect(again.status).toBe(200);
  expect(await again.json()).toMatchObject({ number, created: false });
  expect((await prisma.inventoryLots.findUniqueOrThrow({ where: { LotId: 1 } })).QuantityRemaining.toNumber()).toBe(10);
  expect(await prisma.stockWriteOffs.count()).toBe(1);
});

it("refuses an unknown lot or another product's lot without changing stock", async () => {
  const missing = await writeOff(refund("NOPE-1"));
  expect(missing.status).toBe(409);
  expect(await missing.json()).toMatchObject({ error: "lot_not_found" });
  const other = await writeOff(refund("UBH-261204-01"));
  expect(other.status).toBe(409);
  expect(await other.json()).toMatchObject({ error: "lot_other_product" });
  expect(await prisma.stockWriteOffs.count()).toBe(0);
  expect((await prisma.inventoryLots.findUniqueOrThrow({ where: { LotId: 1 } })).QuantityRemaining.toNumber()).toBe(8);
});

it("refuses malformed requests", async () => {
  expect((await writeOff(refund(undefined, { sourceRef: "bad ref" }))).status).toBe(400);
  expect((await writeOff(refund(undefined, { remarks: "x" }))).status).toBe(400);
  expect((await writeOff(refund(undefined, { lines: [] }))).status).toBe(400);
});

const move = (operation: string, quantity = 2) => stock.POST(new Request("https://ims.test/api/shop/stock", {
  method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  body: JSON.stringify({ operation, orderId: "res-7", lineId: "line-1", productId: 1, quantity }),
}));
const loss = (extra: Record<string, unknown> = {}) => ({
  sourceRef: "company-loss:7a2c:line-1", requestedByName: "Maria Manager",
  remarks: "Company loss: failed delivery, Order #7. Lost by the courier.",
  lines: [{ productId: 1, shopLine: { orderId: "res-7", lineId: "line-1" }, quantity: 2, reason: "lost", orderLineId: "11" }], ...extra,
});

describe("company loss from a shop Order line (no lot code)", () => {
  beforeEach(async () => {
    expect((await move("reserve")).status).toBe(200);
    expect((await move("deduct")).status).toBe(200);
  });

  it("puts the units back into the lot the Order was deducted from and holds them, once", async () => {
    expect((await prisma.inventoryLots.findUniqueOrThrow({ where: { LotId: 1 } })).QuantityRemaining.toNumber()).toBe(6);
    const first = await writeOff(loss());
    expect(first.status).toBe(201);
    const { number } = await first.json();
    const lot = await prisma.inventoryLots.findUniqueOrThrow({ where: { LotId: 1 } });
    expect([lot.QuantityRemaining.toNumber(), lot.ReservedQuantity.toNumber()]).toEqual([8, 2]);
    expect((await prisma.inventories.findFirstOrThrow({ where: { ItemId: 1, LocationId: 1 } })).CurrentStock.toNumber()).toBe(8);
    const swo = await prisma.stockWriteOffs.findUniqueOrThrow({
      where: { SwoNumber: number }, include: { StockWriteOffItems: { include: { StockWriteOffLines: true } } },
    });
    expect(swo).toMatchObject({ Status: "Pending Approval", SourceRef: "company-loss:7a2c:line-1" });
    expect(swo.StockWriteOffItems[0].StockWriteOffLines[0]).toMatchObject({ LotCode: "UBE-261205-02", Reason: "Lost / Missing" });
    expect(await prisma.stockLedgers.count({ where: { ReferenceType: "ShopLoss" } })).toBe(1);

    expect(await (await writeOff(loss())).json()).toMatchObject({ number, created: false });
    expect((await writeOff(loss({ sourceRef: "company-loss:other:line-1" }))).status).toBe(409);
    expect(await prisma.stockWriteOffs.count()).toBe(1);
    expect((await prisma.inventoryLots.findUniqueOrThrow({ where: { LotId: 1 } })).QuantityRemaining.toNumber()).toBe(8);
  });

  it("refuses to add a written-off line back, and to write off a line that was added back", async () => {
    expect((await writeOff(loss())).status).toBe(201);
    expect((await move("add_back")).status).toBe(409);
    await prisma.$executeRawUnsafe('TRUNCATE "StockWriteOffs", "StockLedgers" CASCADE');
    await prisma.$executeRawUnsafe(`UPDATE "ShopStockLines" SET "State" = 'added_back'`);
    expect(await (await writeOff(loss({ sourceRef: "company-loss:again:line-1" }))).json()).toMatchObject({ error: "line_not_deducted" });
  });

  it("refuses a line with both a lot code and a shop line, or a mismatched quantity", async () => {
    const both = loss({ lines: [{ ...loss().lines[0], lotCode: "UBE-261205-02" }] });
    expect((await writeOff(both)).status).toBe(400);
    const wrong = loss({ lines: [{ ...loss().lines[0], quantity: 3 }] });
    expect(await (await writeOff(wrong)).json()).toMatchObject({ error: "line_conflict" });
    expect(await prisma.stockWriteOffs.count()).toBe(0);
  });
});
