"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";
import { getLotItemAbbreviation } from "@/lib/inventory/lot-code";
import { resolveFinishedGoodsLocation } from "@/lib/production/fg-location";
export async function commitBatchInventory(idInput: string | number, body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        const id = positiveId(idInput);
        validateInput(body);
        const locationIdInput = body.locationId ? Number(body.locationId) : null;
        const notesInput = String(body.notes || "").trim();
        const batch = await tx.productionBatches.findUnique({
            where: { BatchId: id },
            include: {
                FinishedProducts: { include: { Items: true } },
                InventoryLots: true,
                ProductionRequests: true,
            },
        });
        if (!batch) {
            return refuse("Batch not found.");
        }
        if (!["For Stock-in", "Passed QA", "Partial Pass"].includes(batch.Status)) {
            return refuse(`Batch cannot be committed to inventory from status "${batch.Status}". It must be cleared by QA first.`);
        }
        // Get the latest QualityInspection for this batch to get accepted quantity
        const inspection = await tx.qualityInspections.findFirst({
            where: { ReferenceId: id, ReferenceType: "ProductionBatch" },
            orderBy: { InspectionId: "desc" },
        });
        const acceptedQty = inspection
            ? Number(inspection.TotalAcceptedQuantity)
            : Number(batch.FinalQuantity || batch.ActualQuantity || batch.EstimatedQuantity || 0);
        if (acceptedQty <= 0) {
            return refuse("No accepted quantity to commit to inventory.");
        }
        // Split QA-accepted quantity into sellable inventory vs. retention samples (capped at acceptedQty)
        const plannedRetention = Math.max(0, Number((batch as any).RetentionQuantity ?? 0));
        const retentionQty = Number(Math.min(acceptedQty, plannedRetention).toFixed(3));
        const sellableQty = Number(Math.max(0, acceptedQty - retentionQty).toFixed(3));
        const lotStatus = sellableQty > 0 ? "Available" : "Depleted";
        // Find storage location (prefers explicit locationId, then IMS_SHOP_WAREHOUSE_ID for CREOMS sync)
        const fgLocation = await resolveFinishedGoodsLocation(tx, locationIdInput);
        if (!fgLocation) {
            return refuse("No active storage location found in the system.");
        }
        const itemId = batch.FinishedProducts?.ItemId || batch.ProductId;
        const now = new Date();
        const result = await (async () => {
            let activeLotId = batch.FgLotId;
            let finalLotCode = (batch.InventoryLots?.LotCode || "").replace(/^FG-/i, "");
            // 1. If FG lot was registered during packaging, update it with sellable + retention quantities
            if (batch.FgLotId && batch.InventoryLots) {
                await tx.inventoryLots.update({
                    where: { LotId: batch.FgLotId },
                    data: {
                        LotCode: finalLotCode || batch.InventoryLots.LotCode,
                        Status: lotStatus,
                        QuantityRemaining: sellableQty,
                        RetentionQuantity: retentionQty,
                        RetentionReservedQuantity: 0,
                        HoldReason: null,
                        LocationId: fgLocation.LocationId,
                    },
                });
            }
            else {
                // Create new lot if not already created
                const year = now.getFullYear();
                const productName = batch.FinishedProducts?.Items?.ItemName || "PROD";
                const itemAbbrev = getLotItemAbbreviation(productName);
                const yy = String(year).slice(-2);
                const mm = String(now.getMonth() + 1).padStart(2, "0");
                const dd = String(now.getDate()).padStart(2, "0");
                const lotSeq = await tx.documentSequences.upsert({
                    where: { DocType_Year: { DocType: `LOT_${itemAbbrev}_${yy}${mm}${dd}`, Year: year } },
                    update: { LastNumber: { increment: 1 } },
                    create: { DocType: `LOT_${itemAbbrev}_${yy}${mm}${dd}`, Year: year, LastNumber: 1 },
                });
                finalLotCode = `${itemAbbrev}-${yy}${mm}${dd}-${String(lotSeq.LastNumber).padStart(2, "0")}`;
                const createdLot = await tx.inventoryLots.create({
                    data: {
                        LotCode: finalLotCode,
                        ItemId: itemId,
                        LocationId: fgLocation.LocationId,
                        SourceType: "Production",
                        ProductionOrderId: id,
                        ReceivedDate: now,
                        ExpiryDate: batch.ExpiryDate,
                        IsExpiryEstimated: false,
                        QuantityReceived: acceptedQty,
                        QuantityRemaining: sellableQty,
                        RetentionQuantity: retentionQty,
                        RetentionReservedQuantity: 0,
                        UomId: batch.FinishedProducts?.Items?.UomId || 1,
                        UnitCost: Number(batch.UnitCost),
                        Status: lotStatus,
                        IsOpeningBalance: false,
                    },
                });
                activeLotId = createdLot.LotId;
            }
            // 2. Update Inventories table (aggregate sellable stock ONLY — never add retention)
            if (sellableQty > 0) {
                const existingInventory = await tx.inventories.findFirst({
                    where: { ItemId: itemId, LocationId: fgLocation.LocationId },
                });
                if (existingInventory) {
                    await tx.inventories.update({
                        where: { InventoryId: existingInventory.InventoryId },
                        data: {
                            CurrentStock: { increment: sellableQty },
                        },
                    });
                }
                else {
                    await tx.inventories.create({
                        data: {
                            ItemId: itemId,
                            LocationId: fgLocation.LocationId,
                            CurrentStock: sellableQty,
                        },
                    });
                }
            }
            // 3. Create StockLedgers audit entry
            if (activeLotId && sellableQty > 0) {
                await tx.stockLedgers.create({
                    data: {
                        ItemId: itemId,
                        LocationId: fgLocation.LocationId,
                        LotId: activeLotId,
                        MovementType: "IN",
                        Quantity: sellableQty,
                        UomId: batch.FinishedProducts?.Items?.UomId || 1,
                        UnitCost: Number(batch.UnitCost || 0),
                        ReferenceType: "ProductionBatch",
                        ReferenceId: batch.BatchNumber,
                        UserId: staff.username,
                        UserName: staff.name,
                        PostedAt: now,
                        Notes: `Production batch committed to inventory. Lot: ${finalLotCode}${retentionQty > 0 ? ` | Retention held: ${retentionQty}` : ""}${notesInput ? ` | Notes: ${notesInput}` : ""}`,
                    },
                });
            }
            if (activeLotId && retentionQty > 0) {
                await tx.stockLedgers.create({
                    data: {
                        ItemId: itemId,
                        LocationId: fgLocation.LocationId,
                        LotId: activeLotId,
                        MovementType: "RETENTION",
                        Quantity: retentionQty,
                        UomId: batch.FinishedProducts?.Items?.UomId || 1,
                        UnitCost: Number(batch.UnitCost || 0),
                        ReferenceType: "ProductionBatch",
                        ReferenceId: batch.BatchNumber,
                        UserId: staff.username,
                        UserName: staff.name,
                        PostedAt: now,
                        Notes: `Retention samples set aside (not for sale). Lot: ${finalLotCode}${notesInput ? ` | Notes: ${notesInput}` : ""}`,
                    },
                });
            }
            // 4. Update Batch status to Stocked In / Completed
            const retentionSummary = retentionQty > 0 ? ` (${retentionQty} retained for QA)` : "";
            const activityLog = `[ACTIVITY:${now.toISOString()}|TITLE:Committed to inventory: ${sellableQty} units added to ${fgLocation.LocationName}${retentionSummary}|ACTOR:${staff.username}]`;
            const updatedNotes = batch.Notes ? `${batch.Notes}\n${activityLog}` : activityLog;
            const completedBatch = await tx.productionBatches.update({
                where: { BatchId: id },
                data: {
                    Status: "Stocked In",
                    CurrentStage: "Completed",
                    Stage: "Completed",
                    CompletedDate: now,
                    FgLotId: activeLotId,
                    Notes: updatedNotes,
                },
            });
            // 5. Update linked Production Request to Completed
            if (batch.ProdReqId) {
                await tx.productionRequests.update({
                    where: { ProdReqId: batch.ProdReqId },
                    data: {
                        Status: "Completed",
                        UpdatedAt: now,
                    },
                });
            }
            return { completedBatch, finalLotCode, acceptedQty, sellableQty, retentionQty };
        })();
        return { result: resourceResult({
                success: true,
                message: result.retentionQty > 0
                    ? `Batch committed! ${result.sellableQty} units added to inventory and ${result.retentionQty} units held in retention under lot ${result.finalLotCode}.`
                    : `Batch successfully committed to inventory! ${result.sellableQty} units added under lot ${result.finalLotCode}.`,
                data: {
                    batchId: result.completedBatch.BatchId,
                    status: result.completedBatch.Status,
                    lotCode: result.finalLotCode,
                    quantityAdded: result.sellableQty,
                    retentionQuantity: result.retentionQty,
                    acceptedQuantity: result.acceptedQty,
                    locationName: fgLocation.LocationName,
                },
            }), audit: { module: "Production & Quality", action: "record.updated", target: { type: "production-batch", id: id, name: String(id) }, description: `${staff.name} committed production batch to inventory (${String(id)})` } };
    }, { module: "Production & Quality", action: "record.updated", target: { type: "operation", id: String(idInput), name: "commitBatchInventory" }, description: "Validation refused for commitBatchInventory", version: auditVersion([idInput, body]) });
}
