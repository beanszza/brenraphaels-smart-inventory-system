"use server";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { read } from "@/lib/stock-transfer/operations";

export async function listFinishedProducts() {
  await requireModule("Stock Transfer");
  return read(async () => {
    const now = new Date();
    const [products, commissaryLocations] = await Promise.all([
      prisma.finishedProducts.findMany({
        include: {
          Items: true,
        },
      }),
      prisma.locations.findMany({
        where: {
          OR: [
            { LocationName: { contains: "Finished", mode: "insensitive" } },
            { LocationType: { contains: "Finished", mode: "insensitive" } },
            { LocationName: { contains: "Commissary", mode: "insensitive" } },
            { LocationType: { contains: "Commissary", mode: "insensitive" } },
            { LocationName: { contains: "Warehouse", mode: "insensitive" } },
            { LocationType: { contains: "Warehouse", mode: "insensitive" } },
            { LocationName: { contains: "Factory", mode: "insensitive" } },
            { IsSystemLocation: true },
          ],
          NOT: [
            { LocationType: { in: ["Branch", "Bazaar", "In Transit", "Disposal", "Quarantine"] } },
            { LocationName: { contains: "Branch", mode: "insensitive" } },
            { LocationName: { contains: "Bazaar", mode: "insensitive" } },
            { LocationName: { contains: "Transit", mode: "insensitive" } },
          ],
        },
        select: { LocationId: true },
      }),
    ]);

    const activeProducts = products.filter((fp) => (fp.Items?.IsActive ?? true) !== false);
    const itemIds = Array.from(new Set(activeProducts.map((fp) => fp.ItemId)));
    const commissaryIds = new Set(commissaryLocations.map((l) => l.LocationId));

    const allActiveLots =
      itemIds.length > 0
        ? await prisma.inventoryLots.findMany({
            where: {
              ItemId: { in: itemIds },
              Status: { in: ["Active", "Available"] },
              QuantityRemaining: { gt: 0 },
              OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: now } }],
            },
            orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
            include: {
              ProductionBatches: {
                select: { ProductId: true },
              },
            },
          })
        : [];

    const response = activeProducts.map((fp) => {
      // Match suggestLots priority:
      // 1. Batch-linked lots in commissary
      // 2. Batch-linked lots anywhere
      // 3. Item-level lots in commissary
      // 4. Item-level lots anywhere
      const itemLots = allActiveLots.filter((l) => l.ItemId === fp.ItemId);
      const batchLots = itemLots.filter((l) =>
        (l.ProductionBatches || []).some((b) => b.ProductId === fp.ProductId)
      );
      const batchInCommissary =
        commissaryIds.size > 0
          ? batchLots.filter((l) => commissaryIds.has(l.LocationId))
          : batchLots;
      const itemInCommissary =
        commissaryIds.size > 0
          ? itemLots.filter((l) => commissaryIds.has(l.LocationId))
          : itemLots;

      const selectedLots =
        batchInCommissary.length > 0
          ? batchInCommissary
          : batchLots.length > 0
          ? batchLots
          : itemInCommissary.length > 0
          ? itemInCommissary
          : itemLots;

      const availableLots = selectedLots
        .map((lot) => ({
          lotId: lot.LotId,
          lotCode: (lot.LotCode || "").replace(/^FG-/i, ""),
          quantityRemaining: Math.max(
            0,
            Number(lot.QuantityRemaining) - Number(lot.ReservedQuantity || 0)
          ),
          expiryDate: lot.ExpiryDate
            ? lot.ExpiryDate.toISOString().split("T")[0]
            : "No Expiry",
        }))
        .filter((l) => l.quantityRemaining > 0);

      const totalAvailable = availableLots.reduce((sum, l) => sum + l.quantityRemaining, 0);

      return {
        productId: fp.ProductId,
        itemId: fp.ItemId,
        sellingPrice: Number(fp.SellingPrice),
        sku: fp.Sku,
        itemName: fp.Items?.ItemName || "",
        variant: fp.Variant,
        totalAvailable,
        availableLots,
      };
    });

    return resourceResult({ success: true, data: response });
  });
}
