"use server";
import type { Prisma } from "@prisma/client";
import { lotSelect, sizeFigures, unlinkedLotWhere } from "@/lib/shop/inventory";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { read, pageNumber } from "@/lib/inventory/mutate";
import { ensureUbeJamHavaneroStock } from "@/lib/inventory/seed-stock";
import { migrateLegacySkusAndLots } from "@/lib/inventory/migrate-codes";
import { scheduleExpiredLotsSweep } from "@/lib/inventory/expire-lots";

const FINISHED_GOODS_CATEGORY_OR: Prisma.CategoriesWhereInput[] = [
  { CategoryName: { contains: "finish", mode: "insensitive" } },
  { CategoryName: { contains: "prod", mode: "insensitive" } },
];

let testStockCleaned = false;
let testStockCleanPromise: Promise<void> | null = null;
function scheduleHousekeeping() {
  if (!testStockCleaned && !testStockCleanPromise) {
    testStockCleanPromise = cleanupTestStock().finally(() => {
      testStockCleanPromise = null;
    });
  }
  void ensureUbeJamHavaneroStock();
  void migrateLegacySkusAndLots();
}
async function cleanupTestStock() {
  if (testStockCleaned) return;
  if (typeof (prisma as any)?.inventoryLots?.findMany !== "function" || typeof (prisma as any)?.stockLedgers?.deleteMany !== "function") return;
  try {
    const testLots = await prisma.inventoryLots.findMany({
      where: {
        OR: [
          { LotCode: "LOT-UBH-2026-0001" },
          { LotCode: { startsWith: "LOT-UJH-2026-" } },
        ],
      },
      select: { LotId: true },
    });
    const lotIds = testLots.map((l) => l.LotId);
    if (lotIds.length > 0) {
      await prisma.stockLedgers.deleteMany({ where: { LotId: { in: lotIds } } });
      await prisma.productionBatches.deleteMany({ where: { FgLotId: { in: lotIds } } });
      await prisma.inventoryLots.deleteMany({ where: { LotId: { in: lotIds } } });
    }
    await prisma.productionBatches.deleteMany({
      where: {
        BatchNumber: {
          in: ["BTH-UBH-2026-0001", "BTH-UJH-250G-001", "BTH-UJH-500G-001"],
        },
      },
    });
    testStockCleaned = true;
  } catch (err) {
    console.warn("[CLEANUP-TEST-STOCK-WARN]", err);
  }
}

export async function listInventory(query = "") {
  await requireModule("Inventory");
  scheduleHousekeeping();
  return read(async () => {
    const searchParams = new URLSearchParams(query);
    const page = pageNumber(searchParams.get("page"), 1, 1000000);
    const pageSize = pageNumber(searchParams.get("pageSize"), 10, 1000);
    const categoryName = searchParams.get("categoryName") || "";
    const section = searchParams.get("section") || "";
    const search = searchParams.get("search") || "";
    const status = searchParams.get("status") || "All";

    const where: Prisma.InventoriesWhereInput = {};

    const itemsFilter: Prisma.ItemsWhereInput = {};

    if (section === "finished-products") {
      itemsFilter.Category = { OR: FINISHED_GOODS_CATEGORY_OR };
    } else if (section === "tools") {
      itemsFilter.Category = {
        NOT: { OR: FINISHED_GOODS_CATEGORY_OR },
        HasExpiry: false,
      };
    } else if (section === "raw-materials") {
      itemsFilter.Category = {
        NOT: { OR: FINISHED_GOODS_CATEGORY_OR },
        HasExpiry: true,
      };
    } else if (categoryName && categoryName !== "All") {
      itemsFilter.Category = {
        CategoryName: {
          contains: categoryName,
          mode: "insensitive",
        },
      };
    }

    if (status === "Active") {
      itemsFilter.IsActive = true;
    } else if (status === "Inactive") {
      itemsFilter.IsActive = false;
    }

    if (search) {
      itemsFilter.OR = [
        { ItemName: { contains: search, mode: "insensitive" } },
        { ItemCode: { contains: search, mode: "insensitive" } },
      ];
    }

    if (Object.keys(itemsFilter).length > 0) {
      where.Items = itemsFilter;
    }

    const [total, records] = await Promise.all([
      prisma.inventories.count({ where }),
      prisma.inventories.findMany({
        where,
        include: {
          Items: {
            include: {
              Category: true,
              UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true,
              Uom: true,
            },
          },
          Locations: true,
        },
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { Items: { ItemName: "asc" } },
      }),
    ]);

    const itemIds = records.map((r) => r.ItemId);

    // Throttled non-blocking expiry status sweep (at most once every 5 minutes)
    scheduleExpiredLotsSweep();

    const needsFinishedProductVariants = section !== "raw-materials" && section !== "tools";

    const [lotAggregations, finishedProductRows] = itemIds.length === 0
      ? [[], []]
      : await Promise.all([
          prisma.inventoryLots.groupBy({
            by: ["ItemId"],
            where: {
              ItemId: { in: itemIds },
              Status: { in: ["Available", "Active"] },
              QuantityRemaining: { gt: 0 },
            },
            _sum: {
              ReservedQuantity: true,
            },
          }),
          // Only fetch finished product variants when needed (skip for Raw Materials and Tools)
          needsFinishedProductVariants
            ? prisma.finishedProducts.findMany({
                where: { ItemId: { in: itemIds } },
                select: {
                  ProductId: true,
                  ItemId: true,
                  Variant: true,
                  Sku: true,
                  Items: {
                    select: {
                      MinStockLevel: true,
                      MaxStockLevel: true,
                      _count: { select: { FinishedProducts: true } },
                      InventoryLots: {
                        where: unlinkedLotWhere,
                        select: lotSelect,
                      },
                    },
                  },
                  ProductionBatches: {
                    select: {
                      InventoryLots: {
                        select: lotSelect,
                      },
                    },
                  },
                },
                orderBy: { ProductId: "asc" },
              })
            : Promise.resolve([]),
        ]);

    const reservedMap: Record<number, number> = {};
    for (const agg of lotAggregations) {
      reservedMap[agg.ItemId] = Number(agg._sum.ReservedQuantity || 0);
    }

    // Map itemId -> list of variants with accurate variant stock
    const variantsMap: Record<
      number,
      Array<{
        productId: number;
        variant: string;
        sku: string;
        currentStock: number;
        reservedStock: number;
        minStockLevel: number;
        maxStockLevel: number;
      }>
    > = {};
    for (const fp of finishedProductRows) {
      if (!variantsMap[fp.ItemId]) variantsMap[fp.ItemId] = [];
      const unlinkedLots =
        fp.Items?._count?.FinishedProducts === 1 ? fp.Items.InventoryLots : undefined;
      const { quantity: variantStock, reserved: variantReserved } = sizeFigures(
        fp.ProductionBatches,
        unlinkedLots
      );

      variantsMap[fp.ItemId].push({
        productId: fp.ProductId,
        variant: fp.Variant || "",
        sku: fp.Sku || "",
        currentStock: variantStock,
        reservedStock: variantReserved,
        minStockLevel: Number(fp.Items?.MinStockLevel ?? 10),
        maxStockLevel: Number(fp.Items?.MaxStockLevel ?? 100),
      });
    }

    const data = records.map((inv) => {
      const item = inv.Items;
      const location = inv.Locations;
      const uom = item.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ?? item.Uom;
      const currentStock = Number(inv.CurrentStock);
      const reservedStock = reservedMap[item.ItemId] || 0;
      const availableStock = Math.max(0, currentStock - reservedStock);
      const minStock = Number(item.MinStockLevel);
      const maxStock = Number(item.MaxStockLevel);

      return {
        inventoryId: inv.InventoryId,
        itemId: item.ItemId,
        itemCode: item.ItemCode,
        itemName: item.ItemName,
        categoryId: item.CategoryId,
        categoryName: item.Category?.CategoryName ?? "",
        locationId: inv.LocationId,
        locationName: location?.LocationName ?? "",
        currentStock,
        reservedStock,
        availableStock,
        minStockLevel: minStock,
        maxStockLevel: maxStock,
        uomId: uom?.UomId ?? item.StockUomId,
        uomName: uom?.Name ?? uom?.Abbreviation ?? "",
        uomAbbreviation: uom?.Abbreviation ?? "",
        isLowStock: currentStock <= minStock,
        isOverStock: maxStock > 0 && currentStock > maxStock,
        isLotTracked: item.IsLotTracked,
        isExpiryTracked: item.IsExpiryTracked,
        categoryHasExpiry: (item.Category as { HasExpiry?: boolean } | null)?.HasExpiry !== false,
        isActive: item.IsActive,
        // Populated for finished goods only; empty array for raw materials / ingredients
        finishedProductVariants: variantsMap[item.ItemId] ?? [],
      };
    });

    return resourceResult({
      success: true,
      data: {
        items: data,
        totalCount: total,
        totalPages: Math.ceil(total / pageSize),
        page,
        pageSize,
      },
    });
  });
}
