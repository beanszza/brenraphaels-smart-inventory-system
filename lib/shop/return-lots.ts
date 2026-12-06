import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { gatewayPort, WRITE_TIMEOUT_MS, type AuditEventInput } from "@/lib/gateway/audit";
import { ensureStockWriteOffTables } from "@/lib/inventory/ensure-tables";
import { notifyModule } from "@/lib/notifications";
import { appOrigin } from "@/lib/portal/config";
import { belongsToSize, productId, StockRefusal, warehouse } from "./stock";

/**
 * Lots a shop Customer bought from, for CREOMS Returns (owner's decision, 2026-12-06): CREOMS shows whether the lot code
 * a Customer gave exists, and once a Manager refunds an unreturnable product it opens a Stock Write-Off for that lot.
 * The sold unit already left the lot when the Order was deducted, so the write-off first puts it back into the lot and
 * then holds it, as every Stock Write-Off does; stock ends where it should and the ledger shows the loss.
 */

const LOT_CODE = /^[A-Za-z0-9][A-Za-z0-9 ./#-]{0,59}$/;
const SOURCE_REF = /^[a-z][a-z0-9-]{0,31}:[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const REASONS: Record<string, string> = { damaged: "Damaged", defective: "Defective", spoiled: "Spoiled", lost: "Lost / Missing" };
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const DISPOSITION = "Disposal / Destruction";

export function lotCode(value: unknown): string {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!LOT_CODE.test(code)) throw new StockRefusal(400, "invalid_lot_code", "Enter the lot code as printed on the label.");
  return code;
}

type LotRow = Prisma.InventoryLotsGetPayload<{ include: { ProductionBatches: { select: { ProductId: true } }; UnitOfMeasures: true } }>;

/** The shop Warehouse's lot with this code, and whether it holds this product Size. */
async function findLot(tx: Prisma.TransactionClient, code: string, sizeId: number, warehouseId: number) {
  const product = await tx.finishedProducts.findUnique({ where: { ProductId: sizeId }, include: { Items: true } });
  if (!product) throw new StockRefusal(404, "product_not_found", "This product Size is unavailable.");
  const lot: LotRow | null = await tx.inventoryLots.findFirst({
    where: { LotCode: { equals: code, mode: "insensitive" }, LocationId: warehouseId },
    include: { ProductionBatches: { select: { ProductId: true } }, UnitOfMeasures: true },
  });
  if (!lot) return { product, lot: null, matchesProduct: false };
  const sizes = await tx.finishedProducts.count({ where: { ItemId: product.ItemId } });
  const matchesProduct = lot.ItemId === product.ItemId && belongsToSize(lot, sizeId, sizes === 1);
  return { product, lot, matchesProduct };
}

const day = (date: Date | null) => date ? date.toISOString().slice(0, 10) : null;

export async function checkLot(code: unknown, size: unknown) {
  const input = { code: lotCode(code), sizeId: productId(size) };
  const warehouseId = await warehouse(prisma);
  const { product, lot, matchesProduct } = await findLot(prisma, input.code, input.sizeId, warehouseId);
  if (!lot) return { lotCode: input.code, found: false, matchesProduct: false };
  return {
    lotCode: lot.LotCode, found: true, matchesProduct,
    itemName: product.Items.ItemName, variant: product.Variant,
    productionDate: day(lot.ManufactureDate ?? lot.ReceivedDate), expiryDate: day(lot.ExpiryDate),
    quantityRemaining: lot.QuantityRemaining.toNumber(), status: lot.Status,
  };
}

/**
 * A line names its lot one of two ways: the lot code a Customer read off a returned product, or the shop Order line whose
 * reserved lots IMS already knows (`shopLine`), for goods that never come back or are written off after a cancellation
 * (company loss, owner's decision 2026-12-07). Exactly one of the two.
 */
type Line = { productId: number; lotCode: string | null; shopLine: { orderId: string; lineId: string } | null; quantity: number; reason: string; orderLineId: string };
type Input = { sourceRef: string; requestedByName: string; remarks: string; lines: Line[] };

const text = (value: unknown, field: string, max: number, min = 1) => {
  const result = typeof value === "string" ? value.trim() : "";
  if (result.length < min || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) {
    throw new StockRefusal(400, "invalid_request", `Enter a valid ${field}.`);
  }
  return result;
};

export function writeOffInput(body: unknown): Input {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new StockRefusal(400, "invalid_request", "Enter the write-off details.");
  const input = body as Record<string, unknown>;
  if (typeof input.sourceRef !== "string" || !SOURCE_REF.test(input.sourceRef)) throw new StockRefusal(400, "invalid_reference", "Enter a valid source reference.");
  if (!Array.isArray(input.lines) || input.lines.length === 0 || input.lines.length > 5) {
    throw new StockRefusal(400, "invalid_request", "Send one to five returned lines.");
  }
  const lines = input.lines.map((raw): Line => {
    const line = (raw ?? {}) as Record<string, unknown>;
    if (typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.quantity > 100000) {
      throw new StockRefusal(400, "invalid_quantity", "Enter a positive whole quantity.");
    }
    if (typeof line.orderLineId !== "string" || !REFERENCE.test(line.orderLineId)) {
      throw new StockRefusal(400, "invalid_reference", "Enter a valid Order line reference.");
    }
    const shop = line.shopLine as Record<string, unknown> | undefined | null;
    if ((shop === undefined || shop === null) === (line.lotCode === undefined || line.lotCode === null)) {
      throw new StockRefusal(400, "invalid_request", "Send either a lot code or a shop Order line.");
    }
    if (shop && (typeof shop !== "object" || typeof shop.orderId !== "string" || !REFERENCE.test(shop.orderId) || typeof shop.lineId !== "string" || !REFERENCE.test(shop.lineId))) {
      throw new StockRefusal(400, "invalid_reference", "Enter a valid shop Order line reference.");
    }
    return {
      productId: productId(line.productId), lotCode: shop ? null : lotCode(line.lotCode),
      shopLine: shop ? { orderId: shop.orderId as string, lineId: shop.lineId as string } : null, quantity: line.quantity,
      reason: typeof line.reason === "string" ? line.reason : "other", orderLineId: line.orderLineId,
    };
  });
  return {
    sourceRef: input.sourceRef,
    requestedByName: text(input.requestedByName, "name", 256),
    remarks: text(input.remarks, "remark", 500, 5),
    lines,
  };
}

/**
 * The lots a shop Order line was deducted from, for a company loss. Only a deducted line qualifies (one added back is in
 * stock again), and a line is written off once: another source reference for it is refused, so stock never counts twice.
 */
async function shopLineLots(tx: Prisma.TransactionClient, line: Line) {
  const { orderId, lineId } = line.shopLine!;
  const shop = await tx.shopStockLines.findUnique({ where: { OrderId_LineId: { OrderId: orderId, LineId: lineId } } });
  if (!shop) throw new StockRefusal(404, "line_not_found", "This shop Order line has no stock in IMS.");
  if (shop.ProductId !== line.productId || !shop.Quantity.equals(line.quantity)) {
    throw new StockRefusal(409, "line_conflict", "This shop Order line has different stock details.");
  }
  if (shop.State !== "deducted") throw new StockRefusal(409, "line_not_deducted", "Only a packed shop Order line that was not added back can be written off.");
  const earlier = await tx.stockLedgers.findFirst({ where: { ReferenceType: "ShopLoss", ReferenceId: JSON.stringify([orderId, lineId]) } });
  if (earlier) throw new StockRefusal(409, "already_written_off", "This shop Order line was already written off.");
  const product = await tx.finishedProducts.findUnique({ where: { ProductId: shop.ProductId }, include: { Items: true } });
  if (!product) throw new StockRefusal(404, "product_not_found", "This product Size is unavailable.");
  const lots = [] as { lot: LotRow; quantity: Prisma.Decimal }[];
  for (const allocation of shop.Allocations as { lotId: number; quantity: string }[]) {
    const lot = await tx.inventoryLots.findUnique({
      where: { LotId: allocation.lotId }, include: { ProductionBatches: { select: { ProductId: true } }, UnitOfMeasures: true },
    });
    if (!lot) throw new StockRefusal(409, "lot_not_found", "A lot this Order line was sold from no longer exists. Ask IMS Staff to check it.");
    lots.push({ lot, quantity: new Prisma.Decimal(allocation.quantity) });
  }
  if (!lots.length) throw new StockRefusal(409, "line_conflict", "This shop Order line has no lots.");
  return { line, product, locationId: shop.WarehouseId, lots };
}

const swoNumber = (year: number, sequence: number) => `SWO-${year}-${String(sequence).padStart(4, "0")}`;

function auditEvent(input: Input, number: string): AuditEventInput {
  return {
    source: "IMS", module: "Inventory", action: "record.created", outcome: "success",
    actor: { type: "service", id: "creoms", display_name: `CREOMS · ${input.requestedByName}` },
    target: { type: "stock-write-off", id: number, display_name: number },
    description: `CREOMS opened Stock Write-Off ${number} for ${input.sourceRef}, refunded by ${input.requestedByName}.`,
    occurred_at: new Date().toISOString(),
    idempotency_key: createHash("sha256").update(JSON.stringify(["creoms-write-off", input.sourceRef])).digest("hex"),
  };
}

/** Puts each returned or lost unit back into its lot and opens one Pending Approval Stock Write-Off that holds them. */
export async function writeOffReturn(input: Input) {
  await ensureStockWriteOffTables();
  for (let attempt = 0; ; attempt++) {
    try {
      const outcome = await prisma.$transaction(async tx => {
        const existing = await tx.stockWriteOffs.findUnique({ where: { SourceRef: input.sourceRef } });
        if (existing) return { created: false, number: existing.SwoNumber, status: existing.Status };
        const warehouseId = await warehouse(tx);
        const now = new Date();
        type Product = Awaited<ReturnType<typeof findLot>>["product"];
        const found = [] as { line: Line; product: Product; locationId: number; lots: { lot: LotRow; quantity: Prisma.Decimal }[] }[];
        for (const line of input.lines) {
          if (line.shopLine) {
            found.push(await shopLineLots(tx, line));
            continue;
          }
          const { product, lot, matchesProduct } = await findLot(tx, line.lotCode!, line.productId, warehouseId);
          if (!lot) throw new StockRefusal(409, "lot_not_found", `Lot ${line.lotCode} is not in the shop Warehouse.`);
          if (!matchesProduct) throw new StockRefusal(409, "lot_other_product", `Lot ${line.lotCode} is not ${product.Items.ItemName} ${product.Variant}.`.trim());
          if (found.some(other => other.lots.some(({ lot: listed }) => listed.LotId === lot.LotId))) throw new StockRefusal(400, "duplicate_lot", `Lot ${line.lotCode} is listed twice.`);
          found.push({ line, product, locationId: warehouseId, lots: [{ lot, quantity: new Prisma.Decimal(line.quantity) }] });
        }
        const shopLines = found.flatMap(({ line }) => line.shopLine ? [JSON.stringify(line.shopLine)] : []);
        if (new Set(shopLines).size !== shopLines.length) throw new StockRefusal(400, "duplicate_line", "A shop Order line is listed twice.");

        const sequence = await tx.documentSequences.upsert({
          where: { DocType_Year: { DocType: "StockWriteOff", Year: now.getFullYear() } },
          update: { LastNumber: { increment: 1 } },
          create: { DocType: "StockWriteOff", Year: now.getFullYear(), LastNumber: 1 },
        });
        const number = swoNumber(now.getFullYear(), sequence.LastNumber);

        for (const { line, lots, product, locationId } of found) {
          for (const { lot, quantity } of lots) {
            // The sold unit is counted back into the lot it left, then held below for the write-off.
            await tx.inventoryLots.update({
              where: { LotId: lot.LotId },
              data: {
                QuantityRemaining: { increment: quantity }, ReservedQuantity: { increment: quantity },
                ...(lot.Status === "Depleted" ? { Status: "Active" } : {}),
              },
            });
            await tx.stockLedgers.create({ data: {
              LotId: lot.LotId, ItemId: product.ItemId, LocationId: locationId, MovementType: "IN",
              Quantity: quantity, UomId: lot.UomId, UnitCost: lot.UnitCost,
              ...(line.shopLine
                ? { ReferenceType: "ShopLoss", ReferenceId: JSON.stringify([line.shopLine.orderId, line.shopLine.lineId]),
                  Notes: `Company loss held for Stock Write-Off ${number}` }
                : { ReferenceType: "ShopReturn", ReferenceId: JSON.stringify([input.sourceRef, line.orderLineId]),
                  Notes: `Customer return held for Stock Write-Off ${number}` }),
              UserId: "creoms", UserName: input.requestedByName, PostedAt: now,
            } });
          }
          const stock = await tx.inventories.updateMany({
            where: { ItemId: product.ItemId, LocationId: locationId },
            data: { CurrentStock: { increment: line.quantity } },
          });
          if (stock.count !== 1) throw new StockRefusal(409, "stock_changed", "Warehouse stock has changed. Ask IMS Staff to check it.");
        }

        const created = await tx.stockWriteOffs.create({ data: {
          SwoNumber: number, Status: "Pending Approval", SourceRef: input.sourceRef,
          RequestedBy: "service/creoms", RequestedByName: input.requestedByName, RequestedAt: now,
          GeneralRemarks: input.remarks, TotalValue: 0, UpdatedAt: now,
          StockWriteOffItems: { create: found.map(({ line, lots, product }) => ({
            Items: { connect: { ItemId: product.ItemId } },
            FinishedProducts: { connect: { ProductId: product.ProductId } },
            ItemType: "Finished Goods", ItemName: product.Items.ItemName, ItemCode: product.Sku,
            VariantName: product.Variant, UnitOfMeasures: { connect: { UomId: lots[0].lot.UomId } },
            UomName: lots[0].lot.UnitOfMeasures.Abbreviation || lots[0].lot.UnitOfMeasures.Name || "Unit", HasExpiry: true,
            StockWriteOffLines: { create: lots.map(({ lot, quantity }) => ({
              InventoryLots: { connect: { LotId: lot.LotId } }, LotCode: lot.LotCode,
              ExpiryDate: lot.ExpiryDate, AvailableBefore: quantity, Quantity: quantity, UnitCost: 0,
              Reason: REASONS[line.reason] ?? "Quality Rejection", Disposition: DISPOSITION,
              Remarks: input.remarks,
            })) },
          })) },
        } });
        const event = auditEvent(input, number), key = event.idempotency_key as string;
        await tx.shopStockAuditOutbox.create({ data: { Key: key, Event: event as unknown as Prisma.InputJsonValue } });
        return { created: true, number: created.SwoNumber, status: created.Status, key };
      }, { isolationLevel: "Serializable", timeout: 15_000 });

      if (outcome.created) {
        await deliverAudit(outcome.key as string);
        await notifyModule("Inventory", {
          type: "approval-requested", title: "Stock Write-Off approval needed",
          body: `${outcome.number} from a refunded shop ${input.lines.some(line => line.shopLine) ? "Order (company loss)" : "Return"} is waiting for approval.`, link: `${appOrigin()}/inventory`,
        }).catch(() => console.error("Write-off notification could not be sent"));
      }
      return { number: outcome.number, status: outcome.status, created: outcome.created };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code) && attempt < 4) continue;
      throw error;
    }
  }
}

async function deliverAudit(key: string) {
  try {
    const row = await prisma.shopStockAuditOutbox.findUnique({ where: { Key: key } });
    if (!row) return;
    await gatewayPort.writeAudit(row.Event as unknown as AuditEventInput, AbortSignal.timeout(WRITE_TIMEOUT_MS));
    await prisma.shopStockAuditOutbox.deleteMany({ where: { Key: key } });
  } catch { console.error("Write-off audit delivery pending"); }
}
