"use server";

import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { read } from "@/lib/inventory/mutate";
import { ensureStockWriteOffTables } from "@/lib/inventory/ensure-tables";

export interface RetentionLotDto {
  lotId: number;
  lotCode: string;
  batchNumber: string;
  itemId: number;
  productId: number | null;
  itemName: string;
  variantName: string;
  sku: string;
  uomName: string;
  locationName: string;
  retentionQuantity: number;
  retentionReservedQuantity: number;
  availableRetentionQuantity: number;
  expiryDate: string | null;
  daysToExpiry: number | null;
  isExpiringSoon: boolean;
  isExpired: boolean;
  receivedDate: string;
  status: string;
}

export interface RetentionProductGroupDto {
  key: string;
  itemId: number;
  productId: number | null;
  itemName: string;
  itemCode: string;
  variantName: string;
  uomName: string;
  totalRetentionQuantity: number;
  totalReservedQuantity: number;
  totalAvailableQuantity: number;
  lotCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  lots: RetentionLotDto[];
}

export interface RetentionInventoryResponse {
  products: RetentionProductGroupDto[];
  summary: {
    totalProducts: number;
    totalLots: number;
    totalRetentionUnits: number;
    expiringSoonLots: number;
    expiredLots: number;
  };
  asOf: string;
}

/**
 * Fast, on-demand query for the Retention Inventory view.
 * Backed by the partial index IX_InventoryLots_RetentionExpiry (WHERE RetentionQuantity > 0).
 * Never mixes with sellable inventory (QuantityRemaining / CurrentStock).
 */
export async function listRetentionInventory() {
  await requireModule("Inventory");
  await ensureStockWriteOffTables();
  return read(async () => {
    const now = new Date();

    const lots = await prisma.inventoryLots.findMany({
      where: {
        RetentionQuantity: { gt: 0 },
      },
      include: {
        Items: {
          include: {
            Category: true,
            Uom: true,
            UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true,
            FinishedProducts: true,
          },
        },
        ProductionBatches: {
          select: {
            BatchId: true,
            BatchNumber: true,
            ProductId: true,
            Recipes: {
              select: {
                UnitOfMeasures: {
                  select: {
                    Abbreviation: true,
                    Name: true,
                  },
                },
              },
            },
            FinishedProducts: {
              select: {
                ProductId: true,
                Variant: true,
                Sku: true,
              },
            },
          },
          orderBy: { BatchId: "desc" },
          take: 1,
        },
        Locations: true,
        UnitOfMeasures: true,
      },
      orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
    });

    const groupsMap = new Map<string, RetentionProductGroupDto>();
    let totalRetentionUnits = 0;
    let totalLots = 0;
    let expiringSoonLots = 0;
    let expiredLots = 0;

    for (const lot of lots) {
      const item = lot.Items;
      if (!item) continue;

      // Skip seeded demo/test lots if any
      if (
        typeof lot.LotCode === "string" &&
        (lot.LotCode.startsWith("LOT-UJH-2026-") || lot.LotCode.startsWith("LOT-UBH-2026-"))
      ) {
        continue;
      }

      const retentionQty = Number(lot.RetentionQuantity || 0);
      if (retentionQty <= 0) continue;

      const retentionReserved = Math.min(
        retentionQty,
        Math.max(0, Number(lot.RetentionReservedQuantity || 0))
      );
      const availableRetention = Number(Math.max(0, retentionQty - retentionReserved).toFixed(3));

      const linkedBatch = lot.ProductionBatches?.[0] ?? null;
      const fp = linkedBatch?.FinishedProducts ?? item.FinishedProducts?.[0] ?? null;
      const productId = fp?.ProductId ?? null;
      const variantName = fp?.Variant || "Standard";
      const sku = fp?.Sku || item.ItemCode || "";
      const uom =
        lot.UnitOfMeasures ??
        item.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ??
        item.Uom;
      const recipeUom = linkedBatch?.Recipes?.UnitOfMeasures;
      const rawUom =
        recipeUom?.Abbreviation ||
        recipeUom?.Name ||
        uom?.Abbreviation ||
        uom?.Name ||
        "pcs";
      const uomName = /^(g|kg|ml|l|mg|oz|lb)$/i.test(rawUom.trim()) ? "pcs" : rawUom;

      const expiryDate = lot.ExpiryDate ? lot.ExpiryDate.toISOString().split("T")[0] : null;
      const daysToExpiry = expiryDate
        ? Math.ceil((new Date(expiryDate).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const isExpired = daysToExpiry !== null && daysToExpiry < 0;
      const isExpiringSoon = daysToExpiry !== null && daysToExpiry >= 0 && daysToExpiry <= 30;

      const lotDto: RetentionLotDto = {
        lotId: lot.LotId,
        lotCode: (lot.LotCode || "").replace(/^FG-/i, ""),
        batchNumber: linkedBatch?.BatchNumber || "",
        itemId: item.ItemId,
        productId,
        itemName: item.ItemName,
        variantName,
        sku,
        uomName,
        locationName: lot.Locations?.LocationName || "",
        retentionQuantity: retentionQty,
        retentionReservedQuantity: retentionReserved,
        availableRetentionQuantity: availableRetention,
        expiryDate,
        daysToExpiry,
        isExpiringSoon,
        isExpired,
        receivedDate: lot.ReceivedDate.toISOString(),
        status: isExpired ? "Expired" : "Retained",
      };

      const groupKey = productId ? `ret-fp-${productId}` : `ret-item-${item.ItemId}`;
      const existing = groupsMap.get(groupKey);
      if (existing) {
        existing.lots.push(lotDto);
        existing.totalRetentionQuantity = Number(
          (existing.totalRetentionQuantity + retentionQty).toFixed(3)
        );
        existing.totalReservedQuantity = Number(
          (existing.totalReservedQuantity + retentionReserved).toFixed(3)
        );
        existing.totalAvailableQuantity = Number(
          (existing.totalAvailableQuantity + availableRetention).toFixed(3)
        );
        existing.lotCount += 1;
        if (isExpired) existing.expiredCount += 1;
        else if (isExpiringSoon) existing.expiringSoonCount += 1;
      } else {
        groupsMap.set(groupKey, {
          key: groupKey,
          itemId: item.ItemId,
          productId,
          itemName: item.ItemName,
          itemCode: sku,
          variantName,
          uomName,
          totalRetentionQuantity: retentionQty,
          totalReservedQuantity: retentionReserved,
          totalAvailableQuantity: availableRetention,
          lotCount: 1,
          expiringSoonCount: isExpiringSoon ? 1 : 0,
          expiredCount: isExpired ? 1 : 0,
          lots: [lotDto],
        });
      }

      totalLots += 1;
      totalRetentionUnits = Number((totalRetentionUnits + retentionQty).toFixed(3));
      if (isExpired) expiredLots += 1;
      else if (isExpiringSoon) expiringSoonLots += 1;
    }

    const products = Array.from(groupsMap.values()).sort((a, b) =>
      `${a.itemName} ${a.variantName}`.localeCompare(`${b.itemName} ${b.variantName}`)
    );

    const payload: RetentionInventoryResponse = {
      products,
      summary: {
        totalProducts: products.length,
        totalLots,
        totalRetentionUnits,
        expiringSoonLots,
        expiredLots,
      },
      asOf: now.toISOString(),
    };

    return resourceResult({ success: true, data: payload });
  });
}
