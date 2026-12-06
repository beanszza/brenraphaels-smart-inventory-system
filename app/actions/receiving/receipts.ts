"use server";
import { auditVersion } from "@/lib/audit";


import { prisma } from "@/lib/prisma";
import { requireAnyModule, requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, positiveId, validateInput } from "@/lib/receiving/mutate";
import { notifyRequester } from "@/lib/receiving/notify";
import { syncRequisitionLifecycleByPoId } from "@/lib/orders/requisition-lifecycle";
import type { ReceiptInput, SignOffReceiptInput } from "@/lib/receiving/inputs";

const MODULE = "Goods Receiving";
// Inbound Processing reads GRNs to create Stock-Ins; only Goods Receiving may change them.
const GRN_READERS = ["Goods Receiving", "Inbound Processing"] as const;

type GrnLotSourceItem = {
  GrnItemId: number;
  ItemId: number;
  SupplierLotCode?: string | null;
  InventoryLots?: { LotCode?: string | null } | null;
  StockInLines?: Array<{
    LotCode?: string | null;
    InventoryLots?: { LotCode?: string | null } | null;
  }> | null;
};

type GrnStockInSource = Array<{
  StockInLines?: Array<{
    GrnItemId?: number | null;
    ItemId?: number | null;
    LotCode?: string | null;
  }> | null;
}> | null | undefined;

function resolveGrnItemLotCode(
  item: GrnLotSourceItem,
  stockIns?: GrnStockInSource
): string | undefined {
  const directLot = item.InventoryLots?.LotCode?.trim();
  if (directLot) return directLot;

  const lineLot =
    item.StockInLines?.[0]?.InventoryLots?.LotCode?.trim() ||
    item.StockInLines?.[0]?.LotCode?.trim();
  if (lineLot) return lineLot;

  if (stockIns && stockIns.length > 0) {
    const allLines = stockIns.flatMap((s) => s.StockInLines ?? []);
    const byGrnItem = allLines.find(
      (l) => l.GrnItemId === item.GrnItemId && l.LotCode?.trim()
    );
    if (byGrnItem?.LotCode?.trim()) return byGrnItem.LotCode.trim();

    const byItem = allLines.find(
      (l) => l.ItemId === item.ItemId && l.LotCode?.trim()
    );
    if (byItem?.LotCode?.trim()) return byItem.LotCode.trim();
  }

  return item.SupplierLotCode?.trim() || undefined;
}

async function loadItemHasExpiryMap(
  tx: import("@prisma/client").Prisma.TransactionClient,
  itemIds: number[]
) {
  const rows = itemIds.length > 0
    ? await tx.items.findMany({
        where: { ItemId: { in: itemIds } },
        select: { ItemId: true, Category: { select: { HasExpiry: true } } },
      })
    : [];
  return new Map<number, boolean>(
    rows.map((row) => [row.ItemId, row.Category?.HasExpiry !== false])
  );
}

export async function listReceipts(query = "") {
  await requireAnyModule(GRN_READERS);
  return read(async () => {
    const searchParams = new URLSearchParams(query);
    const poId = searchParams.get("poId");
    const deliveryId = searchParams.get("deliveryId");
    const status = searchParams.get("status") || "All";

    const where: import("@prisma/client").Prisma.GoodsReceiptsWhereInput = {};
    if (poId) {
      where.PoId = positiveId(poId);
    }
    if (deliveryId) {
      where.DeliveryId = positiveId(deliveryId);
    }
    if (status !== "All") {
      where.Status = status;
    }

    const grns = await prisma.goodsReceipts.findMany({
      where,
      orderBy: { CreatedAt: "desc" },
      include: {
        Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
        StockIns: {
          select: {
            StockInLines: {
              select: { GrnItemId: true, ItemId: true, LotCode: true },
              orderBy: { StockInLineId: "desc" },
            },
          },
        },
        GoodsReceiptItems: {
          orderBy: { GrnItemId: "asc" },
          include: {
            Items: { include: { UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } },
            UnitOfMeasures: true,
            InventoryLots: { select: { LotCode: true } },
            StockInLines: {
              select: { LotCode: true, InventoryLots: { select: { LotCode: true } } },
              orderBy: { StockInLineId: "desc" },
              take: 1,
            },
          }
        }
      }
    });

    const data = grns.map(g => ({
      grnId: g.GrnId,
      grnNumber: g.GrnNumber,
      poId: g.PoId,
      poNumber: g.Deliveries?.PurchaseOrders?.PoNumber,
      deliveryId: g.DeliveryId,
      deliveryNumber: g.Deliveries?.DeliveryNumber,
      supplierId: g.Deliveries?.PurchaseOrders?.SupplierId,
      supplierName: g.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
      status: g.Status,
      receivedDate: g.ReceivedDate,
      receivedBy: g.ReceivedBy,
      notes: g.Notes,
      createdAt: g.CreatedAt,
      items: g.GoodsReceiptItems.map(i => ({
        grnItemId: i.GrnItemId,
        itemId: i.ItemId,
        itemName: i.Items?.ItemName || "",
        poItemId: i.PoItemId,
        orderedQuantity: Number(i.OrderedQuantity),
        previouslyReceivedQuantity: Number(i.PreviouslyReceivedQuantity),
        declaredQuantity: i.DeclaredQuantity == null ? null : Number(i.DeclaredQuantity),
        deliveredQuantity: Number(i.DeliveredQuantity),
        varianceQuantity: Number(i.VarianceQuantity),
        varianceType: i.VarianceType,
        deliveryItemId: i.DeliveryItemId,
        purchaseUomId: i.PurchaseUomId,
        purchaseUomName: i.UnitOfMeasures?.Abbreviation || i.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation || "Unit",
        lotCode: resolveGrnItemLotCode(i, g.StockIns),
        supplierLotCode: i.SupplierLotCode || undefined,
        manufactureDate: i.ManufactureDate ? i.ManufactureDate.toISOString() : undefined,
        expiryDate: i.ExpiryDate ? i.ExpiryDate.toISOString() : undefined,
        notes: i.Notes || undefined
      }))
    }));

    return resourceResult({ success: true, data });

  });
}

/**
 * Lightweight, targeted query for GRNs eligible for Stock-In.
 * Filters in SQL by eligible status, includes item category + current stock balances in parallel,
 * and filters out already fully allocated lines so Create Stock-In opens and selects instantly.
 */
export async function listEligibleReceiptsForStockIn() {
  await requireAnyModule(GRN_READERS);
  return read(async () => {
    const [grns, balances] = await Promise.all([
      prisma.goodsReceipts.findMany({
        where: {
          Status: { in: ["QaCompleted", "Received", "PartiallyPutAway"] },
        },
        orderBy: { CreatedAt: "desc" },
        include: {
          Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
          GoodsReceiptItems: {
            include: {
              Items: {
                select: {
                  ItemName: true,
                  Category: { select: { CategoryName: true } },
                  UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: { select: { Abbreviation: true } },
                },
              },
              UnitOfMeasures: { select: { Abbreviation: true } },
              StockInLines: {
                where: { StockIns: { Status: { not: "Rejected" } } },
                select: { QuantityToStock: true },
              },
            },
          },
        },
      }),
      prisma.inventories.groupBy({
        by: ["ItemId"],
        _sum: { CurrentStock: true },
      }),
    ]);

    const stockByItemId = new Map<number, number>(
      balances.map((b) => [b.ItemId, Number(b._sum.CurrentStock || 0)])
    );

    const data = grns
      .map((g) => {
        const eligibleItems = g.GoodsReceiptItems
          .map((i) => {
            const delivered = Number(i.DeliveredQuantity || 0);
            const allocated = (i.StockInLines || []).reduce(
              (sum, line) => sum + Number(line.QuantityToStock || 0),
              0
            );
            const remaining = Math.max(0, delivered - allocated);
            return {
              grnItemId: i.GrnItemId,
              itemId: i.ItemId,
              itemName: i.Items?.ItemName || "",
              categoryName: i.Items?.Category?.CategoryName || "Raw Material",
              poItemId: i.PoItemId,
              orderedQuantity: Number(i.OrderedQuantity),
              previouslyReceivedQuantity: Number(i.PreviouslyReceivedQuantity),
              declaredQuantity: i.DeclaredQuantity == null ? null : Number(i.DeclaredQuantity),
              deliveredQuantity: remaining,
              varianceQuantity: Number(i.VarianceQuantity),
              varianceType: i.VarianceType,
              deliveryItemId: i.DeliveryItemId,
              purchaseUomId: i.PurchaseUomId,
              purchaseUomName:
                i.UnitOfMeasures?.Abbreviation ||
                i.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation ||
                "Unit",
              currentStock: stockByItemId.get(i.ItemId) ?? 0,
              supplierLotCode: i.SupplierLotCode || undefined,
              manufactureDate: i.ManufactureDate ? i.ManufactureDate.toISOString() : undefined,
              expiryDate: i.ExpiryDate ? i.ExpiryDate.toISOString() : undefined,
              notes: i.Notes || undefined,
            };
          })
          .filter((item) => item.deliveredQuantity > 0);

        return {
          grnId: g.GrnId,
          grnNumber: g.GrnNumber,
          poId: g.PoId,
          poNumber: g.Deliveries?.PurchaseOrders?.PoNumber || "",
          deliveryId: g.DeliveryId ?? undefined,
          deliveryNumber: g.Deliveries?.DeliveryNumber || "",
          supplierId: g.Deliveries?.PurchaseOrders?.SupplierId || g.SupplierId || 0,
          supplierName: g.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
          receivingLocationId: g.ReceivingLocationId,
          receivingLocationName: "",
          deliveryNoteNumber: g.DeliveryNoteNumber || "",
          status: g.Status,
          receivedDate: g.ReceivedDate ? g.ReceivedDate.toISOString() : "",
          receivedBy: g.ReceivedBy || "",
          createdBy: g.CreatedBy || "",
          createdAt: g.CreatedAt ? g.CreatedAt.toISOString() : "",
          notes: g.Notes || undefined,
          items: eligibleItems,
        };
      })
      .filter((g) => g.items.length > 0);

    return resourceResult({ success: true, data });
  });
}

export async function createReceipt(body: ReceiptInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    validateInput(body);

    const delivery = await tx.deliveries.findUnique({
      where: { DeliveryId: body.deliveryId },
      include: { PurchaseOrders: { include: { PurchaseOrderItems: true } }, DeliveryItems: true }
    });

    if (!delivery) {
      return refuse(`Delivery ${body.deliveryId} not found.`);
    }

    if (delivery.Status !== "Arrived") {
      return refuse(`Only Arrived deliveries can have a Goods Receipt Note created. Current status: ${delivery.Status}.`);
    }

    // Check if GRN already exists for this delivery (not cancelled/rejected)
    const existing = await tx.goodsReceipts.findFirst({
      where: { DeliveryId: body.deliveryId, Status: { notIn: ["Cancelled", "Rejected"] } }
    });
    if (existing && existing.Status !== "Draft") {
      return refuse(`An active GRN already exists for this delivery.`);
    }

    if (!body.items || body.items.length === 0) {
      return refuse("GRN must contain at least one item.");
    }

    const year = new Date().getFullYear();
    const seq = await tx.documentSequences.upsert({
      where: { DocType_Year: { DocType: "GoodsReceiptNote", Year: year } },
      update: { LastNumber: { increment: 1 } },
      create: { DocType: "GoodsReceiptNote", Year: year, LastNumber: 1 },
    });
    let nextGrnSeq = Number(seq.LastNumber || 1);
    const existingGrnRows = await tx.goodsReceipts.findMany({
      select: { GrnNumber: true },
    });
    if (existingGrnRows.length > 0) {
      for (const row of existingGrnRows) {
        const match = row.GrnNumber?.match(new RegExp(`^GRN-${year}-(\\d+)$`));
        if (match) {
          const num = parseInt(match[1], 10);
          if (num >= nextGrnSeq) nextGrnSeq = num + 1;
        }
      }
    }
    const grnNumber = existing?.GrnNumber || `GRN-${year}-${String(nextGrnSeq).padStart(4, '0')}`;

    let receivingLocation = await tx.locations.findFirst({
      where: {
        IsActive: true,
        OR: [
          { LocationName: { equals: "Factory", mode: "insensitive" } },
          { IsSystemLocation: true, LocationType: "Warehouse" },
          { LocationType: "Warehouse" },
          { IsSystemLocation: true },
        ],
      },
      orderBy: { IsSystemLocation: "desc" },
    });
    if (!receivingLocation) {
      const existingLocations = await tx.locations.findMany({
        select: { LocationId: true },
      });
      const maxLocationId = existingLocations.reduce(
        (max, l) => (l.LocationId > max ? l.LocationId : max),
        0
      );
      receivingLocation = await tx.locations.create({
        data: {
          ...(maxLocationId > 0 ? { LocationId: maxLocationId + 1 } : {}),
          LocationName: "Factory",
          LocationType: "Warehouse",
          Status: "Active",
          Address: "Central Factory",
          IsActive: true,
          IsSystemLocation: true,
        },
      });
    }

    // Aggregate total delivered per delivery item to handle multi-batch splits accurately
    const totalDeliveredByDeliveryItem = new Map<number, number>();
    for (const itemReq of body.items) {
      const delItem = delivery.DeliveryItems.find(i =>
        itemReq.deliveryItemId ? i.DeliveryItemId === itemReq.deliveryItemId : i.ItemId === itemReq.itemId
      );
      if (delItem) {
        const qty = Number(itemReq.deliveredQuantity ?? itemReq.actualReceivedQuantity ?? 0);
        totalDeliveredByDeliveryItem.set(
          delItem.DeliveryItemId,
          (totalDeliveredByDeliveryItem.get(delItem.DeliveryItemId) || 0) + qty
        );
      }
    }

    const itemHasExpiryMap = await loadItemHasExpiryMap(
      tx,
      [...new Set(delivery.DeliveryItems.map(i => i.ItemId))]
    );

    const grnItems = [];
    for (const itemReq of body.items) {
      const delItem = delivery.DeliveryItems.find(i =>
        itemReq.deliveryItemId ? i.DeliveryItemId === itemReq.deliveryItemId : i.ItemId === itemReq.itemId
      );
      if (!delItem) {
        return refuse(`Item ${itemReq.itemId} was not in the delivery shipment.`);
      }

      const poItem = delivery.PurchaseOrders.PurchaseOrderItems.find(i => i.PoItemId === delItem.PoItemId);
      if (!poItem || (itemReq.poItemId && itemReq.poItemId !== poItem.PoItemId)) {
        return refuse("Every GRN line must match its delivery and purchase-order line.");
      }

      const declared = Number(delItem.DeclaredQuantity);
      const delivered = Number(itemReq.deliveredQuantity ?? itemReq.actualReceivedQuantity ?? 0);

      if (delivered < 0) {
        return refuse(`Actual received quantity cannot be negative.`);
      }

      const totalDeliveredForItem = totalDeliveredByDeliveryItem.get(delItem.DeliveryItemId) ?? delivered;
      const netVariance = totalDeliveredForItem - declared;

      const categoryHasExpiry = itemHasExpiryMap.get(delItem.ItemId) ?? true;
      grnItems.push({
        PoItemId: poItem.PoItemId,
        ItemId: delItem.ItemId,
        OrderedQuantity: poItem.PoItemQuantity,
        PreviouslyReceivedQuantity: 0,
        DeclaredQuantity: declared,
        DeliveredQuantity: delivered,
        VarianceQuantity: Math.abs(netVariance),
        VarianceType: netVariance < 0 ? "Short" : netVariance > 0 ? "Over" : "Exact",
        DeliveryItemId: delItem.DeliveryItemId,
        PurchaseUomId: poItem.PurchaseUomId,
        SupplierLotCode: itemReq.supplierLotCode?.trim() || null,
        ManufactureDate: itemReq.manufactureDate ? new Date(itemReq.manufactureDate) : null,
        ExpiryDate: categoryHasExpiry && itemReq.expiryDate ? new Date(itemReq.expiryDate) : null,
        Notes: itemReq.notes?.trim() || null,
      });
    }

    const newGrn = existing
      ? (await tx.goodsReceiptItems.deleteMany({ where: { GrnId: existing.GrnId } }),
        await tx.goodsReceipts.update({
          where: { GrnId: existing.GrnId },
          data: {
            ReceivingLocationId: receivingLocation.LocationId,
            Status: "Draft",
            ReceivedDate: new Date(),
            DeliveryNoteNumber: body.deliveryNoteNumber?.trim() || delivery.DeliveryNoteNumber || grnNumber,
            SupplierDrNumber: body.supplierDrNumber?.trim() || null,
            SupplierInvoiceNumber: body.supplierInvoiceNumber?.trim() || null,
            ReceivingBay: body.receivingBay?.trim() || null,
            Carrier: body.carrier?.trim() || delivery.Carrier,
            ReceivedBy: staff.username,
            Notes: body.notes?.trim(),
            GoodsReceiptItems: {
              create: grnItems,
            },
          },
          include: {
            Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
            GoodsReceiptItems: {
              include: { Items: { include: { UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } }, UnitOfMeasures: true },
            },
          },
        }))
      : await tx.goodsReceipts.create({
          data: {
            GrnNumber: grnNumber,
            PoId: delivery.PoId,
            DeliveryId: delivery.DeliveryId,
            SupplierId: delivery.SupplierId,
            ReceivingLocationId: receivingLocation.LocationId,
            Status: "Draft",
            ReceivedDate: new Date(),
            DeliveryNoteNumber: body.deliveryNoteNumber?.trim() || delivery.DeliveryNoteNumber || grnNumber,
            SupplierDrNumber: body.supplierDrNumber?.trim() || null,
            SupplierInvoiceNumber: body.supplierInvoiceNumber?.trim() || null,
            ReceivingBay: body.receivingBay?.trim() || null,
            Carrier: body.carrier?.trim() || delivery.Carrier,
            ReceivedBy: staff.username,
            CreatedBy: staff.username,
            Notes: body.notes?.trim(),
            CreatedAt: new Date(),
            GoodsReceiptItems: {
              create: grnItems,
            },
          },
          include: {
            Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
            GoodsReceiptItems: {
              include: { Items: { include: { UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } }, UnitOfMeasures: true },
            },
          },
        });

    const response = {
      grnId: newGrn.GrnId,
      grnNumber: newGrn.GrnNumber,
      poId: newGrn.PoId,
      poNumber: newGrn.Deliveries?.PurchaseOrders?.PoNumber,
      deliveryId: newGrn.DeliveryId,
      deliveryNumber: newGrn.Deliveries?.DeliveryNumber,
      supplierId: newGrn.Deliveries?.PurchaseOrders?.SupplierId,
      supplierName: newGrn.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
      status: newGrn.Status,
      receivedDate: newGrn.ReceivedDate,
      receivedBy: newGrn.ReceivedBy,
      notes: newGrn.Notes,
      createdAt: newGrn.CreatedAt,
      items: newGrn.GoodsReceiptItems.map(i => ({
        grnItemId: i.GrnItemId,
        itemId: i.ItemId,
        itemName: i.Items?.ItemName || "",
        poItemId: i.PoItemId,
        orderedQuantity: Number(i.OrderedQuantity),
        previouslyReceivedQuantity: Number(i.PreviouslyReceivedQuantity),
        declaredQuantity: i.DeclaredQuantity == null ? null : Number(i.DeclaredQuantity),
        deliveredQuantity: Number(i.DeliveredQuantity),
        varianceQuantity: Number(i.VarianceQuantity),
        varianceType: i.VarianceType,
        deliveryItemId: i.DeliveryItemId,
        purchaseUomId: i.PurchaseUomId,
        purchaseUomName: i.UnitOfMeasures?.Abbreviation || i.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation || "Unit",
        supplierLotCode: i.SupplierLotCode || undefined,
        manufactureDate: i.ManufactureDate ? i.ManufactureDate.toISOString() : undefined,
        expiryDate: i.ExpiryDate ? i.ExpiryDate.toISOString() : undefined,
        notes: i.Notes || undefined
      }))
    };

    return { result: resourceResult({ success: true, message: "Draft GRN created successfully.", data: response }), audit: { module: MODULE, action: "record.created", target: { type: "goods-receipt", id: newGrn.GrnId, name: newGrn.GrnNumber }, description: `${staff.name} created goods receipt ${newGrn.GrnNumber}` } };

  }, { module: "Goods Receiving", action: "record.updated", target: { type: "operation", id: "createReceipt", name: "createReceipt" }, description: "Validation refused for createReceipt", version: auditVersion([body]) });
}

export async function getReceipt(idInput: string | number) {
  await requireAnyModule(GRN_READERS);
  return read(async () => {
    const id = positiveId(idInput);
    const grn = await prisma.goodsReceipts.findUnique({
      where: { GrnId: id },
      include: {
        Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
        StockIns: {
          select: {
            StockInLines: {
              select: { GrnItemId: true, ItemId: true, LotCode: true },
              orderBy: { StockInLineId: "desc" },
            },
          },
        },
        GoodsReceiptItems: {
          orderBy: { GrnItemId: "asc" },
          include: {
            Items: { include: { UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } },
            UnitOfMeasures: true,
            InventoryLots: { select: { LotCode: true } },
            StockInLines: {
              select: { LotCode: true, InventoryLots: { select: { LotCode: true } } },
              orderBy: { StockInLineId: "desc" },
              take: 1,
            },
          }
        }
      }
    });

    if (!grn) {
      return refuse(`Goods Receipt Note ${id} not found.`);
    }

    const data = {
      grnId: grn.GrnId,
      grnNumber: grn.GrnNumber,
      poId: grn.PoId,
      poNumber: grn.Deliveries?.PurchaseOrders?.PoNumber,
      deliveryId: grn.DeliveryId,
      deliveryNumber: grn.Deliveries?.DeliveryNumber,
      supplierId: grn.Deliveries?.PurchaseOrders?.SupplierId,
      supplierName: grn.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
      status: grn.Status,
      receivedDate: grn.ReceivedDate,
      receivedBy: grn.ReceivedBy,
      notes: grn.Notes,
      createdAt: grn.CreatedAt,
      items: grn.GoodsReceiptItems.map(i => ({
        grnItemId: i.GrnItemId,
        itemId: i.ItemId,
        itemName: i.Items?.ItemName || "",
        poItemId: i.PoItemId,
        orderedQuantity: Number(i.OrderedQuantity),
        previouslyReceivedQuantity: Number(i.PreviouslyReceivedQuantity),
        declaredQuantity: i.DeclaredQuantity == null ? null : Number(i.DeclaredQuantity),
        deliveredQuantity: Number(i.DeliveredQuantity),
        varianceQuantity: Number(i.VarianceQuantity),
        varianceType: i.VarianceType,
        deliveryItemId: i.DeliveryItemId,
        purchaseUomId: i.PurchaseUomId,
        purchaseUomName: i.UnitOfMeasures?.Abbreviation || i.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation || "Unit",
        lotCode: resolveGrnItemLotCode(i, grn.StockIns),
        supplierLotCode: i.SupplierLotCode || undefined,
        manufactureDate: i.ManufactureDate ? i.ManufactureDate.toISOString() : undefined,
        expiryDate: i.ExpiryDate ? i.ExpiryDate.toISOString() : undefined,
        notes: i.Notes || undefined
      }))
    };

    return resourceResult({ success: true, data });

  });
}

export async function updateReceipt(idInput: string | number, body: ReceiptInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);
    validateInput(body);

    const grn = await tx.goodsReceipts.findUnique({
      where: { GrnId: id },
      include: { GoodsReceiptItems: true, Deliveries: { include: { DeliveryItems: true, PurchaseOrders: { include: { PurchaseOrderItems: true } } } } }
    });

    if (!grn) {
      return refuse(`Goods Receipt Note ${id} not found.`);
    }

    if (grn.Status !== "Draft") {
      return refuse(`Only Draft GRNs can be edited. Current status: ${grn.Status}.`);
    }

    if (!body.items || body.items.length === 0) {
      return refuse("GRN must contain at least one item.");
    }

    // Aggregate total delivered per delivery item to handle multi-batch splits accurately
    const totalDeliveredByItem = new Map<number, number>();
    for (const itemReq of body.items) {
      const delItem = grn.Deliveries?.DeliveryItems?.find(i =>
        itemReq.deliveryItemId ? i.DeliveryItemId === itemReq.deliveryItemId : i.ItemId === itemReq.itemId
      );
      const key = delItem ? delItem.DeliveryItemId : itemReq.itemId;
      const qty = Number(itemReq.deliveredQuantity ?? itemReq.actualReceivedQuantity ?? 0);
      totalDeliveredByItem.set(key, (totalDeliveredByItem.get(key) || 0) + qty);
    }

    const itemHasExpiryMap = await loadItemHasExpiryMap(
      tx,
      [...new Set([...(grn.Deliveries?.DeliveryItems || []).map(i => i.ItemId), ...body.items.map(i => i.itemId)])]
    );

    const grnItems = [];
    for (const itemReq of body.items) {
      const oldItem = grn.GoodsReceiptItems?.find(i =>
        itemReq.deliveryItemId ? i.DeliveryItemId === itemReq.deliveryItemId : i.ItemId === itemReq.itemId
      );
      const delItem = grn.Deliveries?.DeliveryItems?.find(i =>
        itemReq.deliveryItemId ? i.DeliveryItemId === itemReq.deliveryItemId : i.ItemId === itemReq.itemId
      );
      const poItem = grn.Deliveries?.PurchaseOrders?.PurchaseOrderItems?.find(i =>
        delItem ? i.PoItemId === delItem.PoItemId : i.ItemId === itemReq.itemId
      );

      if (!oldItem && !delItem) {
        return refuse(`Item ${itemReq.itemId} is not part of this GRN.`);
      }

      const declared = oldItem?.DeclaredQuantity != null
        ? Number(oldItem.DeclaredQuantity)
        : Number(delItem?.DeclaredQuantity ?? 0);
      const delivered = Number(itemReq.deliveredQuantity ?? itemReq.actualReceivedQuantity ?? 0);

      if (delivered < 0) {
        return refuse(`Actual received quantity cannot be negative.`);
      }

      const key = delItem ? delItem.DeliveryItemId : itemReq.itemId;
      const totalDeliveredForItem = totalDeliveredByItem.get(key) ?? delivered;
      const netVariance = totalDeliveredForItem - declared;

      const resolvedItemId = oldItem?.ItemId ?? delItem!.ItemId;
      const categoryHasExpiry = itemHasExpiryMap.get(resolvedItemId) ?? true;
      grnItems.push({
        PoItemId: oldItem?.PoItemId ?? poItem?.PoItemId ?? itemReq.poItemId!,
        ItemId: resolvedItemId,
        OrderedQuantity: oldItem?.OrderedQuantity ?? poItem?.PoItemQuantity ?? declared,
        PreviouslyReceivedQuantity: oldItem?.PreviouslyReceivedQuantity ?? 0,
        DeclaredQuantity: declared,
        DeliveredQuantity: delivered,
        VarianceQuantity: Math.abs(netVariance),
        VarianceType: netVariance < 0 ? "Short" : netVariance > 0 ? "Over" : "Exact",
        DeliveryItemId: oldItem?.DeliveryItemId ?? delItem?.DeliveryItemId ?? itemReq.deliveryItemId ?? null,
        PurchaseUomId: oldItem?.PurchaseUomId ?? poItem?.PurchaseUomId ?? 1,
        SupplierLotCode: itemReq.supplierLotCode?.trim() || oldItem?.SupplierLotCode || null,
        ManufactureDate: itemReq.manufactureDate ? new Date(itemReq.manufactureDate) : oldItem?.ManufactureDate ?? null,
        ExpiryDate: categoryHasExpiry && itemReq.expiryDate
          ? new Date(itemReq.expiryDate)
          : oldItem?.ExpiryDate ?? null,
        Notes: itemReq.notes?.trim() || oldItem?.Notes || null,
      });
    }

    await tx.goodsReceiptItems.deleteMany({ where: { GrnId: id } });

    const updatedGrn = await tx.goodsReceipts.update({
      where: { GrnId: id },
      data: {
        Notes: body.notes !== undefined ? body.notes?.trim() : grn.Notes,
        GoodsReceiptItems: {
          create: grnItems
        }
      },
      include: {
        Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
        GoodsReceiptItems: {
          include: { Items: { include: { UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } }, UnitOfMeasures: true }
        }
      }
    });

    const response = {
      grnId: updatedGrn.GrnId,
      grnNumber: updatedGrn.GrnNumber,
      poId: updatedGrn.PoId,
      poNumber: updatedGrn.Deliveries?.PurchaseOrders?.PoNumber,
      deliveryId: updatedGrn.DeliveryId,
      deliveryNumber: updatedGrn.Deliveries?.DeliveryNumber,
      supplierId: updatedGrn.Deliveries?.PurchaseOrders?.SupplierId,
      supplierName: updatedGrn.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
      status: updatedGrn.Status,
      receivedDate: updatedGrn.ReceivedDate,
      receivedBy: updatedGrn.ReceivedBy,
      notes: updatedGrn.Notes,
      createdAt: updatedGrn.CreatedAt,
      items: updatedGrn.GoodsReceiptItems.map(i => ({
        grnItemId: i.GrnItemId,
        itemId: i.ItemId,
        itemName: i.Items?.ItemName || "",
        poItemId: i.PoItemId,
        orderedQuantity: Number(i.OrderedQuantity),
        previouslyReceivedQuantity: Number(i.PreviouslyReceivedQuantity),
        declaredQuantity: i.DeclaredQuantity == null ? null : Number(i.DeclaredQuantity),
        deliveredQuantity: Number(i.DeliveredQuantity),
        varianceQuantity: Number(i.VarianceQuantity),
        varianceType: i.VarianceType,
        deliveryItemId: i.DeliveryItemId,
        purchaseUomId: i.PurchaseUomId,
        purchaseUomName: i.UnitOfMeasures?.Abbreviation || i.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation || "Unit",
        supplierLotCode: i.SupplierLotCode || undefined,
        manufactureDate: i.ManufactureDate ? i.ManufactureDate.toISOString() : undefined,
        expiryDate: i.ExpiryDate ? i.ExpiryDate.toISOString() : undefined,
        notes: i.Notes || undefined
      }))
    };

    return { result: resourceResult({ success: true, message: "Draft GRN updated successfully.", data: response }), audit: { module: MODULE, action: "record.updated", target: { type: "goods-receipt", id: updatedGrn.GrnId, name: updatedGrn.GrnNumber }, description: `${staff.name} updated goods receipt ${updatedGrn.GrnNumber}` } };

  }, { module: "Goods Receiving", action: "record.updated", target: { type: "operation", id: String(idInput), name: "updateReceipt" }, description: "Validation refused for updateReceipt", version: auditVersion([idInput, body]) });
}

export async function postReceipt(idInput: string | number) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);

    const grn = await tx.goodsReceipts.findUnique({
      where: { GrnId: id },
      include: {
        GoodsReceiptItems: { orderBy: { GrnItemId: "asc" } }
      }
    });

    if (!grn) {
      return refuse(`Goods Receipt Note ${id} not found.`);
    }

    if (grn.Status !== "Draft") {
      return refuse(`Only GRNs in Draft status can be posted for QA. Current status: ${grn.Status}.`);
    }

    const { updatedGrn, inspection } = await (async () => {
      // 1. Advance GRN status to QaPending
      const result = await tx.goodsReceipts.update({
        where: { GrnId: id },
        data: { Status: "QaPending", PostedBy: staff.username, PostedAt: new Date() }
      });

      // 2. Automatically generate or refresh QA Inspection keyed by GRN number (no separate QC number)
      const existingInspection = await tx.qualityInspections.findFirst({
        where: { ReferenceType: "GRN", ReferenceId: grn.GrnId },
      });

      let createdOrUpdatedInspection;
      if (existingInspection) {
        await tx.qualityInspectionItems.deleteMany({
          where: { InspectionId: existingInspection.InspectionId },
        });
        createdOrUpdatedInspection = await tx.qualityInspections.update({
          where: { InspectionId: existingInspection.InspectionId },
          data: {
            Status: "Pending",
            InspectorId: staff.username,
            InspectorName: staff.name,
            InspectionDate: new Date(),
            QualityInspectionItems: {
              create: grn.GoodsReceiptItems.map((item) => ({
                ItemId: item.ItemId,
                DeliveredQuantity: item.DeliveredQuantity,
                AcceptedQuantity: 0,
                RejectedQuantity: 0,
                ConcessionQuantity: 0,
              }))
            }
          },
          include: { QualityInspectionItems: { orderBy: { InspectionItemId: "asc" } } },
        });
      } else {
        let inspectionNumber = grn.GrnNumber;
        const collision = await tx.qualityInspections.findUnique({
          where: { InspectionNumber: inspectionNumber },
        });
        if (collision) {
          inspectionNumber = `${grn.GrnNumber}-${grn.GrnId}`;
        }

        createdOrUpdatedInspection = await tx.qualityInspections.create({
          data: {
            InspectionNumber: inspectionNumber,
            InspectionType: "Receiving",
            ReferenceType: "GRN",
            ReferenceId: grn.GrnId,
            ReferenceNumber: grn.GrnNumber,
            InspectorId: staff.username,
            InspectorName: staff.name,
            InspectionDate: new Date(),
            Status: "Pending",
            QualityInspectionItems: {
              create: grn.GoodsReceiptItems.map((item) => ({
                ItemId: item.ItemId,
                DeliveredQuantity: item.DeliveredQuantity,
                AcceptedQuantity: 0,
                RejectedQuantity: 0,
                ConcessionQuantity: 0,
              }))
            }
          },
          include: { QualityInspectionItems: { orderBy: { InspectionItemId: "asc" } } },
        });
      }

      const mappedInspection = {
        inspectionId: createdOrUpdatedInspection.InspectionId,
        inspectionNumber: createdOrUpdatedInspection.ReferenceNumber || createdOrUpdatedInspection.InspectionNumber,
        referenceId: createdOrUpdatedInspection.ReferenceId,
        status: createdOrUpdatedInspection.Status,
        items: (createdOrUpdatedInspection.QualityInspectionItems || []).map((qi) => ({
          inspectionItemId: qi.InspectionItemId,
          itemId: qi.ItemId,
          lotId: qi.LotId,
          deliveredQuantity: Number(qi.DeliveredQuantity),
          acceptedQuantity: Number(qi.AcceptedQuantity),
          rejectedQuantity: Number(qi.RejectedQuantity),
          concessionQuantity: Number(qi.ConcessionQuantity),
        })),
      };

      return { updatedGrn: result, inspection: mappedInspection };
    })();

    return { result: resourceResult({ success: true, message: "GRN posted for QA inspection.", data: { ...updatedGrn, inspection } }), audit: { module: MODULE, action: "record.updated", target: { type: "goods-receipt", id: updatedGrn.GrnId, name: updatedGrn.GrnNumber }, description: `${staff.name} posted goods receipt for QA ${updatedGrn.GrnNumber}` } };

  }, { module: "Goods Receiving", action: "record.updated", target: { type: "operation", id: String(idInput), name: "postReceipt" }, description: "Validation refused for postReceipt", version: auditVersion([idInput]) });
}

export async function cancelReceipt(idInput: string | number) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);

    const grn = await tx.goodsReceipts.findUnique({
      where: { GrnId: id },
      include: { Deliveries: true }
    });

    if (!grn) {
      return refuse(`Goods Receipt Note ${id} not found.`);
    }

    if (grn.Status !== "Draft") {
      return refuse(`Only Draft GRNs can be cancelled. Current status: ${grn.Status}.`);
    }

    const updatedGrn = await tx.goodsReceipts.update({
      where: { GrnId: id },
      data: { Status: "Cancelled" }
    });

    if (grn.Deliveries && grn.DeliveryId !== null) {
      await tx.deliveries.update({
        where: { DeliveryId: grn.DeliveryId },
        data: { Status: "Arrived" } // Revert delivery status back to arrived so it can be re-received
      });
    }
    await syncRequisitionLifecycleByPoId(tx, grn.PoId);

    return { result: resourceResult({ success: true, message: "GRN cancelled successfully.", data: updatedGrn }), audit: { module: MODULE, action: "record.updated", target: { type: "goods-receipt", id: updatedGrn.GrnId, name: updatedGrn.GrnNumber }, description: `${staff.name} cancelled goods receipt ${updatedGrn.GrnNumber}` } };

  }, { module: "Goods Receiving", action: "record.updated", target: { type: "operation", id: String(idInput), name: "cancelReceipt" }, description: "Validation refused for cancelReceipt", version: auditVersion([idInput]) });
}

export async function rejectReceipt(idInput: string | number, body: ReceiptInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);
    validateInput(body);

    const grn = await tx.goodsReceipts.findUnique({
      where: { GrnId: id },
      include: {
        Deliveries: {
          include: {
            DeliveryItems: true,
            PurchaseOrders: { include: { PurchaseOrderItems: true } },
          },
        },
        PurchaseOrders: true,
        GoodsReceiptItems: true,
      },
    });

    if (!grn) {
      return refuse(`Goods Receipt Note ${id} not found.`);
    }

    if (grn.Status === "Completed" || grn.Status === "Cancelled") {
      return refuse(`Cannot reject a GRN in ${grn.Status} status.`);
    }

    const reason = body.reason?.trim() || "Rejected by user.";
    const now = new Date();

    const updatedGrn = await tx.goodsReceipts.update({
      where: { GrnId: id },
      data: {
        Status: "Rejected",
        RejectedBy: staff.username,
        RejectedAt: now,
        RejectionReason: reason,
        Notes: grn.Notes ? `${grn.Notes}\nRejected: ${reason}` : `Rejected: ${reason}`
      }
    });

    if (grn.Deliveries && grn.DeliveryId !== null) {
      await tx.deliveries.update({
        where: { DeliveryId: grn.DeliveryId },
        data: { Status: "Rejected" }
      });
    }

    // Automatically log Discrepancy records for every line item on this rejected shipment
    const existingDiscrepancies = await tx.discrepancies.count({
      where: { GrnId: grn.GrnId },
    });

    if (existingDiscrepancies === 0) {
      const year = now.getFullYear();
      const poNumber = grn.Deliveries?.PurchaseOrders?.PoNumber || grn.PurchaseOrders?.PoNumber || "";
      const deliveryNumber = grn.Deliveries?.DeliveryNumber || null;

      // Aggregate by ItemId in case multiple batches were recorded for the same item
      const itemMap = new Map<number, { orderedQty: number; declaredQty: number }>();
      if (grn.GoodsReceiptItems?.length > 0) {
        for (const line of grn.GoodsReceiptItems) {
          const prev = itemMap.get(line.ItemId);
          const declared = line.DeclaredQuantity != null ? Number(line.DeclaredQuantity) : Number(line.OrderedQuantity);
          if (!prev) {
            itemMap.set(line.ItemId, {
              orderedQty: Number(line.OrderedQuantity),
              declaredQty: declared,
            });
          }
        }
      } else if (grn.Deliveries?.DeliveryItems?.length) {
        for (const delItem of grn.Deliveries.DeliveryItems) {
          const poItem = grn.Deliveries.PurchaseOrders?.PurchaseOrderItems?.find(p => p.PoItemId === delItem.PoItemId);
          itemMap.set(delItem.ItemId, {
            orderedQty: Number(poItem?.PoItemQuantity ?? delItem.DeclaredQuantity),
            declaredQty: Number(delItem.DeclaredQuantity),
          });
        }
      }

      for (const [itemId, qtys] of itemMap.entries()) {
        const dscSeq = await tx.documentSequences.upsert({
          where: { DocType_Year: { DocType: "Discrepancy", Year: year } },
          update: { LastNumber: { increment: 1 } },
          create: { DocType: "Discrepancy", Year: year, LastNumber: 1 },
        });
        const dscNumber = `DSC-${year}-${String(dscSeq.LastNumber).padStart(4, "0")}`;

        await tx.discrepancies.create({
          data: {
            DiscrepancyNumber: dscNumber,
            DiscrepancyType: "Rejected",
            GrnId: grn.GrnId,
            GrnNumber: grn.GrnNumber,
            PoId: grn.PoId,
            PoNumber: poNumber,
            DeliveryId: grn.DeliveryId,
            DeliveryNumber: deliveryNumber,
            ItemId: itemId,
            OrderedQuantity: qtys.orderedQty,
            PreviouslyReceivedQty: 0,
            CurrentReceivedQty: 0,
            DiscrepancyQuantity: Math.max(1, qtys.declaredQty || qtys.orderedQty),
            Status: "Open",
            ResolutionNotes: `Entire shipment rejected: ${reason}`,
            CreatedAt: now,
          },
        });
      }
    }
    await syncRequisitionLifecycleByPoId(tx, grn.PoId);

    return { result: resourceResult({ success: true, message: "GRN rejected and discrepancy records logged.", data: updatedGrn }), audit: { module: MODULE, action: "delivery.discrepancy_logged", subjectUsername: grn.CreatedBy, target: { type: "goods-receipt", id: updatedGrn.GrnId, name: updatedGrn.GrnNumber }, description: `${staff.name} rejected goods receipt ${updatedGrn.GrnNumber}` }, after: () => notifyRequester(grn.CreatedBy, "rejected", updatedGrn.GrnNumber, MODULE) };

  }, { module: "Goods Receiving", action: "record.updated", target: { type: "operation", id: String(idInput), name: "rejectReceipt" }, description: "Validation refused for rejectReceipt", version: auditVersion([idInput, body]) });
}

export async function proceedToQa(idInput: string | number) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);

    const grn = await tx.goodsReceipts.findUnique({
      where: { GrnId: id },
    });

    if (!grn) {
      return refuse(`Goods Receipt Note ${id} not found.`);
    }

    if (grn.Status !== "Draft") {
      return refuse(`Only Draft GRNs can proceed to QA. Current status: ${grn.Status}.`);
    }

    const updatedGrn = await tx.goodsReceipts.update({
      where: { GrnId: id },
      data: { Status: "QaPending" }
    });

    return { result: resourceResult({ success: true, message: "GRN moved to QA Pending.", data: updatedGrn }), audit: { module: MODULE, action: "record.updated", target: { type: "goods-receipt", id: updatedGrn.GrnId, name: updatedGrn.GrnNumber }, description: `${staff.name} moved goods receipt to QA ${updatedGrn.GrnNumber}` } };

  }, { module: "Goods Receiving", action: "record.updated", target: { type: "operation", id: String(idInput), name: "proceedToQa" }, description: "Validation refused for proceedToQa", version: auditVersion([idInput]) });
}

/**
 * Single-step GRN creation + QA sign-off: saves the Goods Receipt Note directly as
 * QaCompleted (or Rejected), records the completed Quality Inspection, and logs any
 * variance / QA-rejection discrepancies in one transaction with one revalidation.
 */
export async function signOffReceipt(body: SignOffReceiptInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    validateInput(body);

    const delivery = await tx.deliveries.findUnique({
      where: { DeliveryId: body.deliveryId },
      include: {
        PurchaseOrders: { include: { PurchaseOrderItems: true, Suppliers: true } },
        DeliveryItems: true,
      },
    });

    if (!delivery) {
      return refuse(`Delivery ${body.deliveryId} not found.`);
    }

    if (delivery.Status !== "Arrived") {
      return refuse(`Only Arrived deliveries can have a Goods Receipt Note created. Current status: ${delivery.Status}.`);
    }

    const existing = await tx.goodsReceipts.findFirst({
      where: { DeliveryId: body.deliveryId, Status: { notIn: ["Cancelled", "Rejected"] } },
    });
    if (existing && existing.Status !== "Draft") {
      return refuse("An active GRN already exists for this delivery.");
    }

    if (!body.items || body.items.length === 0) {
      return refuse("GRN must contain at least one item.");
    }

    const now = new Date();
    const year = now.getFullYear();

    // Generate next GRN number (O(1) lookup via prefix + desc order instead of full table scan)
    let grnNumber = existing?.GrnNumber;
    if (!grnNumber) {
      const [seq, latestGrn] = await Promise.all([
        tx.documentSequences.upsert({
          where: { DocType_Year: { DocType: "GoodsReceiptNote", Year: year } },
          update: { LastNumber: { increment: 1 } },
          create: { DocType: "GoodsReceiptNote", Year: year, LastNumber: 1 },
        }),
        tx.goodsReceipts.findFirst({
          where: { GrnNumber: { startsWith: `GRN-${year}-` } },
          orderBy: { GrnNumber: "desc" },
          select: { GrnNumber: true },
        }),
      ]);
      let nextGrnSeq = Number(seq.LastNumber || 1);
      const match = latestGrn?.GrnNumber?.match(new RegExp(`^GRN-${year}-(\\d+)$`));
      if (match) {
        const maxNum = parseInt(match[1], 10);
        if (maxNum >= nextGrnSeq) {
          nextGrnSeq = maxNum + 1;
          await tx.documentSequences.update({
            where: { DocType_Year: { DocType: "GoodsReceiptNote", Year: year } },
            data: { LastNumber: nextGrnSeq },
          });
        }
      }
      grnNumber = `GRN-${year}-${String(nextGrnSeq).padStart(4, "0")}`;
    }

    // Resolve receiving location & item expiry metadata in parallel
    const [foundLocation, itemHasExpiryMap] = await Promise.all([
      tx.locations.findFirst({
        where: {
          IsActive: true,
          OR: [
            { LocationName: { equals: "Factory", mode: "insensitive" } },
            { IsSystemLocation: true, LocationType: "Warehouse" },
            { LocationType: "Warehouse" },
            { IsSystemLocation: true },
          ],
        },
        orderBy: { IsSystemLocation: "desc" },
      }),
      loadItemHasExpiryMap(tx, [...new Set(delivery.DeliveryItems.map((i) => i.ItemId))]),
    ]);

    let receivingLocation = foundLocation;
    if (!receivingLocation) {
      const latestLoc = await tx.locations.findFirst({
        orderBy: { LocationId: "desc" },
        select: { LocationId: true },
      });
      receivingLocation = await tx.locations.create({
        data: {
          ...(latestLoc?.LocationId ? { LocationId: latestLoc.LocationId + 1 } : {}),
          LocationName: "Factory",
          LocationType: "Warehouse",
          Status: "Active",
          Address: "Central Factory",
          IsActive: true,
          IsSystemLocation: true,
        },
      });
    }

    // Aggregate raw delivered per delivery item (supports multi-batch splits)
    const totalDeliveredByDeliveryItem = new Map<number, number>();
    for (const itemReq of body.items) {
      const delItem = delivery.DeliveryItems.find((i) =>
        itemReq.deliveryItemId ? i.DeliveryItemId === itemReq.deliveryItemId : i.ItemId === itemReq.itemId
      );
      if (delItem) {
        const qty = Number(itemReq.deliveredQuantity ?? itemReq.actualReceivedQuantity ?? 0);
        totalDeliveredByDeliveryItem.set(
          delItem.DeliveryItemId,
          (totalDeliveredByDeliveryItem.get(delItem.DeliveryItemId) || 0) + qty
        );
      }
    }

    const grnItemsToCreate: Array<{
      PoItemId: number;
      ItemId: number;
      OrderedQuantity: import("@prisma/client").Prisma.Decimal | number;
      PreviouslyReceivedQuantity: number;
      DeclaredQuantity: number;
      DeliveredQuantity: number;
      VarianceQuantity: number;
      VarianceType: string;
      DeliveryItemId: number;
      PurchaseUomId: number;
      SupplierLotCode: string | null;
      ManufactureDate: Date | null;
      ExpiryDate: Date | null;
      Notes: string | null;
    }> = [];
    const qaItemsToCreate: Array<{
      ItemId: number;
      DeliveredQuantity: number;
      AcceptedQuantity: number;
      RejectedQuantity: number;
      ConcessionQuantity: number;
      DefectReason: string | null;
      Notes: string | null;
    }> = [];

    // Track per-item totals (using raw delivered qty before QA splits) for variance discrepancies
    const byItem = new Map<number, { ordered: number; declared: number; received: number }>();
    let totalReceived = 0;
    let totalAccepted = 0;
    let totalRejected = 0;

    for (const itemReq of body.items) {
      const delItem = delivery.DeliveryItems.find((i) =>
        itemReq.deliveryItemId ? i.DeliveryItemId === itemReq.deliveryItemId : i.ItemId === itemReq.itemId
      );
      if (!delItem) {
        return refuse(`Item ${itemReq.itemId} was not in the delivery shipment.`);
      }
      const poItem = delivery.PurchaseOrders.PurchaseOrderItems.find((i) => i.PoItemId === delItem.PoItemId);
      if (!poItem || (itemReq.poItemId && itemReq.poItemId !== poItem.PoItemId)) {
        return refuse("Every GRN line must match its delivery and purchase-order line.");
      }

      const declared = Number(delItem.DeclaredQuantity);
      const delivered = Number(itemReq.deliveredQuantity ?? itemReq.actualReceivedQuantity ?? 0);
      if (delivered < 0) {
        return refuse("Actual received quantity cannot be negative.");
      }

      const accepted = Number(itemReq.acceptedQuantity ?? delivered);
      const rejected = Number(itemReq.rejectedQuantity ?? 0);
      const concession = Number(itemReq.concessionQuantity ?? 0);
      if (accepted + rejected + concession > delivered + 1e-6) {
        return refuse("Inspection quantities exceed the delivered quantity.");
      }

      totalReceived += delivered;
      totalAccepted += accepted;
      totalRejected += rejected;

      const prevTotals = byItem.get(delItem.ItemId) || {
        ordered: Number(poItem.PoItemQuantity),
        declared,
        received: 0,
      };
      prevTotals.received += delivered;
      byItem.set(delItem.ItemId, prevTotals);

      const totalDeliveredForItem = totalDeliveredByDeliveryItem.get(delItem.DeliveryItemId) ?? delivered;
      const netVariance = totalDeliveredForItem - declared;
      const categoryHasExpiry = itemHasExpiryMap.get(delItem.ItemId) ?? true;
      const combinedNotes = [itemReq.notes?.trim(), itemReq.qaNotes?.trim()].filter(Boolean).join(" | ") || null;

      grnItemsToCreate.push({
        PoItemId: poItem.PoItemId,
        ItemId: delItem.ItemId,
        OrderedQuantity: poItem.PoItemQuantity,
        PreviouslyReceivedQuantity: 0,
        DeclaredQuantity: declared,
        DeliveredQuantity: accepted,
        VarianceQuantity: Math.abs(netVariance),
        VarianceType: netVariance < 0 ? "Short" : netVariance > 0 ? "Over" : "Exact",
        DeliveryItemId: delItem.DeliveryItemId,
        PurchaseUomId: poItem.PurchaseUomId,
        SupplierLotCode: itemReq.supplierLotCode?.trim() || null,
        ManufactureDate: itemReq.manufactureDate ? new Date(itemReq.manufactureDate) : null,
        ExpiryDate: categoryHasExpiry && itemReq.expiryDate ? new Date(itemReq.expiryDate) : null,
        Notes: combinedNotes,
      });

      qaItemsToCreate.push({
        ItemId: delItem.ItemId,
        DeliveredQuantity: delivered,
        AcceptedQuantity: accepted,
        RejectedQuantity: rejected,
        ConcessionQuantity: concession,
        DefectReason: itemReq.defectReason?.trim() || null,
        Notes: itemReq.qaNotes?.trim() || null,
      });
    }

    const finalGrnStatus = totalAccepted === 0 && totalRejected > 0 ? "Rejected" : "QaCompleted";

    // 1. Create (or replace legacy draft) GRN directly in final QA-completed / Rejected status
    const savedGrn = existing
      ? (await tx.goodsReceiptItems.deleteMany({ where: { GrnId: existing.GrnId } }),
        await tx.goodsReceipts.update({
          where: { GrnId: existing.GrnId },
          data: {
            ReceivingLocationId: receivingLocation.LocationId,
            Status: finalGrnStatus,
            ReceivedDate: now,
            PostedBy: staff.username,
            PostedAt: now,
            DeliveryNoteNumber: body.deliveryNoteNumber?.trim() || delivery.DeliveryNoteNumber || grnNumber,
            SupplierDrNumber: body.supplierDrNumber?.trim() || null,
            SupplierInvoiceNumber: body.supplierInvoiceNumber?.trim() || null,
            ReceivingBay: body.receivingBay?.trim() || null,
            Carrier: body.carrier?.trim() || delivery.Carrier,
            ReceivedBy: staff.username,
            Notes: body.notes?.trim() || null,
            GoodsReceiptItems: { create: grnItemsToCreate },
          },
          include: {
            Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
            GoodsReceiptItems: {
              orderBy: { GrnItemId: "asc" },
              include: { Items: { include: { UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } }, UnitOfMeasures: true },
            },
          },
        }))
      : await tx.goodsReceipts.create({
          data: {
            GrnNumber: grnNumber,
            PoId: delivery.PoId,
            DeliveryId: delivery.DeliveryId,
            SupplierId: delivery.SupplierId,
            ReceivingLocationId: receivingLocation.LocationId,
            Status: finalGrnStatus,
            ReceivedDate: now,
            PostedBy: staff.username,
            PostedAt: now,
            DeliveryNoteNumber: body.deliveryNoteNumber?.trim() || delivery.DeliveryNoteNumber || grnNumber,
            SupplierDrNumber: body.supplierDrNumber?.trim() || null,
            SupplierInvoiceNumber: body.supplierInvoiceNumber?.trim() || null,
            ReceivingBay: body.receivingBay?.trim() || null,
            Carrier: body.carrier?.trim() || delivery.Carrier,
            ReceivedBy: staff.username,
            CreatedBy: staff.username,
            Notes: body.notes?.trim() || null,
            CreatedAt: now,
            GoodsReceiptItems: { create: grnItemsToCreate },
          },
          include: {
            Deliveries: { include: { PurchaseOrders: { include: { Suppliers: true } } } },
            GoodsReceiptItems: {
              orderBy: { GrnItemId: "asc" },
              include: { Items: { include: { UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } }, UnitOfMeasures: true },
            },
          },
        });

    // 2. Create completed Quality Inspection directly
    const existingInspection = await tx.qualityInspections.findFirst({
      where: { ReferenceType: "GRN", ReferenceId: savedGrn.GrnId },
      select: { InspectionId: true },
    });
    if (existingInspection) {
      await tx.qualityInspectionItems.deleteMany({ where: { InspectionId: existingInspection.InspectionId } });
      await tx.qualityInspections.update({
        where: { InspectionId: existingInspection.InspectionId },
        data: {
          Status: "Completed",
          InspectorId: staff.username,
          InspectorName: staff.name,
          InspectionDate: now,
          CompletedAt: now,
          CompletedBy: staff.username,
          OverallNotes: body.overallNotes?.trim() || null,
          TotalReceivedQuantity: totalReceived,
          TotalAcceptedQuantity: totalAccepted,
          TotalRejectedQuantity: totalRejected,
          QualityInspectionItems: { create: qaItemsToCreate },
        },
      });
    } else {
      let inspectionNumber = savedGrn.GrnNumber;
      const collision = await tx.qualityInspections.findUnique({
        where: { InspectionNumber: inspectionNumber },
        select: { InspectionId: true },
      });
      if (collision) {
        inspectionNumber = `${savedGrn.GrnNumber}-${savedGrn.GrnId}`;
      }
      await tx.qualityInspections.create({
        data: {
          InspectionNumber: inspectionNumber,
          InspectionType: "Receiving",
          ReferenceType: "GRN",
          ReferenceId: savedGrn.GrnId,
          ReferenceNumber: savedGrn.GrnNumber,
          InspectorId: staff.username,
          InspectorName: staff.name,
          InspectionDate: now,
          CompletedAt: now,
          CompletedBy: staff.username,
          Status: "Completed",
          OverallNotes: body.overallNotes?.trim() || null,
          TotalReceivedQuantity: totalReceived,
          TotalAcceptedQuantity: totalAccepted,
          TotalRejectedQuantity: totalRejected,
          QualityInspectionItems: { create: qaItemsToCreate },
        },
      });
    }

    // 3. Batch-create any variance (Short/Over) and QA Rejection discrepancies
    const poNumber = delivery.PurchaseOrders?.PoNumber || "";
    const deliveryNumber = delivery.DeliveryNumber || null;
    const pendingDiscrepancies: Array<{
      DiscrepancyType: string;
      ItemId: number;
      OrderedQuantity: number;
      CurrentReceivedQty: number;
      DiscrepancyQuantity: number;
      ResolutionNotes: string;
    }> = [];

    for (const [itemId, totals] of byItem.entries()) {
      const diff = totals.received - totals.declared;
      if (diff !== 0) {
        pendingDiscrepancies.push({
          DiscrepancyType: diff < 0 ? "PartialShort" : "OverSupply",
          ItemId: itemId,
          OrderedQuantity: totals.ordered,
          CurrentReceivedQty: totals.received,
          DiscrepancyQuantity: Math.abs(diff),
          ResolutionNotes:
            diff < 0
              ? `Receiving count shortage (${totals.received} received vs ${totals.declared} declared)`
              : `Receiving over-supply (${totals.received} received vs ${totals.declared} declared)`,
        });
      }
    }

    for (const qaLine of qaItemsToCreate) {
      if (qaLine.RejectedQuantity > 0) {
        const itemTotals = byItem.get(qaLine.ItemId);
        pendingDiscrepancies.push({
          DiscrepancyType: "Rejected",
          ItemId: qaLine.ItemId,
          OrderedQuantity: itemTotals?.ordered ?? qaLine.DeliveredQuantity,
          CurrentReceivedQty: qaLine.AcceptedQuantity,
          DiscrepancyQuantity: qaLine.RejectedQuantity,
          ResolutionNotes: qaLine.DefectReason ? `QA Rejected: ${qaLine.DefectReason}` : "Rejected during receiving QA",
        });
      }
    }

    if (pendingDiscrepancies.length > 0) {
      const count = pendingDiscrepancies.length;
      const [dscSeq, latestDsc] = await Promise.all([
        tx.documentSequences.upsert({
          where: { DocType_Year: { DocType: "Discrepancy", Year: year } },
          update: { LastNumber: { increment: count } },
          create: { DocType: "Discrepancy", Year: year, LastNumber: count },
        }),
        tx.discrepancies.findFirst({
          where: { DiscrepancyNumber: { startsWith: `DSC-${year}-` } },
          orderBy: { DiscrepancyNumber: "desc" },
          select: { DiscrepancyNumber: true },
        }),
      ]);
      let startSeq = Number(dscSeq.LastNumber || count) - count + 1;
      const dscMatch = latestDsc?.DiscrepancyNumber?.match(new RegExp(`^DSC-${year}-(\\d+)$`));
      if (dscMatch) {
        const maxFound = parseInt(dscMatch[1], 10);
        if (startSeq <= maxFound) {
          startSeq = maxFound + 1;
          await tx.documentSequences.update({
            where: { DocType_Year: { DocType: "Discrepancy", Year: year } },
            data: { LastNumber: startSeq + count - 1 },
          });
        }
      }

      await tx.discrepancies.createMany({
        data: pendingDiscrepancies.map((d, idx) => ({
          DiscrepancyNumber: `DSC-${year}-${String(startSeq + idx).padStart(4, "0")}`,
          DiscrepancyType: d.DiscrepancyType,
          GrnId: savedGrn.GrnId,
          GrnNumber: savedGrn.GrnNumber,
          PoId: savedGrn.PoId,
          PoNumber: poNumber,
          DeliveryId: savedGrn.DeliveryId,
          DeliveryNumber: deliveryNumber,
          ItemId: d.ItemId,
          OrderedQuantity: d.OrderedQuantity,
          PreviouslyReceivedQty: 0,
          CurrentReceivedQty: d.CurrentReceivedQty,
          DiscrepancyQuantity: d.DiscrepancyQuantity,
          Status: "Open",
          ResolutionNotes: d.ResolutionNotes,
          CreatedAt: now,
        })),
      });
    }

    await syncRequisitionLifecycleByPoId(tx, savedGrn.PoId);

    const response = {
      grnId: savedGrn.GrnId,
      grnNumber: savedGrn.GrnNumber,
      poId: savedGrn.PoId,
      poNumber: savedGrn.Deliveries?.PurchaseOrders?.PoNumber,
      deliveryId: savedGrn.DeliveryId,
      deliveryNumber: savedGrn.Deliveries?.DeliveryNumber,
      supplierId: savedGrn.Deliveries?.PurchaseOrders?.SupplierId,
      supplierName: savedGrn.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
      status: savedGrn.Status,
      receivedDate: savedGrn.ReceivedDate,
      receivedBy: savedGrn.ReceivedBy,
      notes: savedGrn.Notes,
      createdAt: savedGrn.CreatedAt,
      items: savedGrn.GoodsReceiptItems.map((i) => ({
        grnItemId: i.GrnItemId,
        itemId: i.ItemId,
        itemName: i.Items?.ItemName || "",
        poItemId: i.PoItemId,
        orderedQuantity: Number(i.OrderedQuantity),
        previouslyReceivedQuantity: Number(i.PreviouslyReceivedQuantity),
        declaredQuantity: i.DeclaredQuantity == null ? null : Number(i.DeclaredQuantity),
        deliveredQuantity: Number(i.DeliveredQuantity),
        varianceQuantity: Number(i.VarianceQuantity),
        varianceType: i.VarianceType,
        deliveryItemId: i.DeliveryItemId,
        purchaseUomId: i.PurchaseUomId,
        purchaseUomName:
          i.UnitOfMeasures?.Abbreviation ||
          i.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation ||
          "Unit",
        supplierLotCode: i.SupplierLotCode || undefined,
        manufactureDate: i.ManufactureDate ? i.ManufactureDate.toISOString() : undefined,
        expiryDate: i.ExpiryDate ? i.ExpiryDate.toISOString() : undefined,
        notes: i.Notes || undefined,
      })),
    };

    return {
      result: resourceResult({
        success: true,
        message: `Goods Receipt Note ${savedGrn.GrnNumber} signed off and QA completed.`,
        data: response,
      }),
      audit: {
        module: MODULE,
        action: "goods_receipt.inspected",
        target: { type: "goods-receipt", id: savedGrn.GrnId, name: savedGrn.GrnNumber },
        description: `${staff.name} signed off goods receipt and quality inspection ${savedGrn.GrnNumber}`,
      },
    };
  }, { module: "Goods Receiving", action: "goods_receipt.inspected", target: { type: "operation", id: "signOffReceipt", name: "signOffReceipt" }, description: "Validation refused for signOffReceipt", version: auditVersion([body]) });
}
