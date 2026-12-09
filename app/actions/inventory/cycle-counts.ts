"use server";
import { auditVersion } from "@/lib/audit";


import { requireModule } from "@/lib/portal/staff";
import { mutate, positiveId, refuse } from "@/lib/inventory/mutate";
import { mapCycleCount } from "@/lib/inventory/dto";
import { checkAndNotifyLowStock, type StockDrop } from "@/lib/inventory/low-stock-notify";
import { resourceResult } from "@/lib/resources/result";

export async function createCycleCount(input: { locationId: number; notes?: string }) {
  const staff = await requireModule("Inventory");
  return mutate(staff, async tx => {
    const locationId = positiveId(input?.locationId);
    if (input.notes !== undefined && (typeof input.notes !== "string" || input.notes.length > 10000)) refuse("Invalid notes.");
    if (!await tx.locations.findUnique({ where: { LocationId: locationId } })) refuse("Location not found.");
    const year = new Date().getFullYear();
    const seq = await tx.documentSequences.upsert({
      where: { DocType_Year: { DocType: "CycleCount", Year: year } },
      update: { LastNumber: { increment: 1 } }, create: { DocType: "CycleCount", Year: year, LastNumber: 1 },
    });
    const inventories = await tx.inventories.findMany({ where: { LocationId: locationId } });
    const count = await tx.cycleCounts.create({ data: {
      CountNumber: `CC-${year}-${String(seq.LastNumber).padStart(4, "0")}`, LocationId: locationId,
      CountDate: new Date(), Status: "Open", CountedBy: staff.username, Notes: input.notes ?? "",
      TotalSystemValue: 0, TotalCountedValue: 0, TotalVarianceValue: 0,
      CycleCountItems: { create: inventories.map(inv => ({ ItemId: inv.ItemId,
        SystemQuantity: inv.CurrentStock, CountedQuantity: 0, UnitCost: 0 })) },
    }, include: { Locations: true, CycleCountItems: true } });
    return { result: resourceResult({ success: true, message: "Cycle count created.", data: mapCycleCount(count) }),
      audit: { module: "Inventory", action: "record.created", target: { type: "cycle-count", id: count.CycleCountId, name: count.CountNumber },
        description: `${staff.name} created cycle count ${count.CountNumber}` } };
  }, { module: "Inventory", action: "record.updated", target: { type: "operation", id: "createCycleCount", name: "createCycleCount" }, description: "Validation refused for createCycleCount", version: auditVersion([input]) });
}

export async function reconcileCycleCount(idInput: number) {
  const staff = await requireModule("Inventory");
  return mutate(staff, async tx => {
    const id = positiveId(idInput);
    const count = await tx.cycleCounts.findUnique({ where: { CycleCountId: id }, include: { CycleCountItems: true } });
    if (!count) refuse("Cycle count not found.");
    if (count.Status !== "Open") refuse(`Cannot reconcile a count with status "${count.Status}".`);
    const stockDrops: StockDrop[] = [];
    for (const item of count.CycleCountItems) {
      const variance = Number(item.CountedQuantity) - Number(item.SystemQuantity);
      if (variance === 0) continue;
      const existingInv = variance < 0
        ? await tx.inventories.findUnique({ where: { ItemId_LocationId: { ItemId: item.ItemId, LocationId: count.LocationId } } })
        : null;
      if (variance < 0 && existingInv) {
        const previousStock = Number(existingInv.CurrentStock || 0);
        if (previousStock + variance < 0) {
          refuse("Cannot reconcile: stock changed since count started and would go negative.");
        }
      }
      await tx.inventories.updateMany({
        where: {
          ItemId: item.ItemId,
          LocationId: count.LocationId,
          ...(variance < 0 ? { CurrentStock: { gte: Math.abs(variance) } } : {}),
        },
        data: { CurrentStock: { increment: variance } },
      });
      if (existingInv && variance < 0) {
        const previousStock = Number(existingInv.CurrentStock || 0);
        stockDrops.push({
          itemId: item.ItemId,
          locationId: count.LocationId,
          previousStock,
          currentStock: previousStock + variance,
        });
      }
    }
    const updated = await tx.cycleCounts.update({ where: { CycleCountId: id }, data: {
      Status: "Reconciled", ReconciledDate: new Date(), ReconciledBy: staff.username,
    } });
    return { result: resourceResult({ success: true, message: "Cycle count reconciled. Inventory adjusted.",
      data: { cycleCountId: updated.CycleCountId, status: updated.Status } }),
      audit: { module: "Inventory", action: "cycle_count.reconciled", target: { type: "cycle-count", id, name: count.CountNumber },
        description: `${staff.name} reconciled cycle count ${count.CountNumber} and adjusted inventory` },
      after: stockDrops.length > 0 ? () => checkAndNotifyLowStock(stockDrops) : undefined };
  }, { module: "Inventory", action: "cycle_count.reconciled", target: { type: "operation", id: String(idInput), name: "reconcileCycleCount" }, description: "Validation refused for reconcileCycleCount", version: auditVersion([idInput]) });
}
