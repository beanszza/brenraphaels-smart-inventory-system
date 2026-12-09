"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { ISSUANCE_INCLUDE, mapMaterialIssuance } from "@/lib/production/material-issuances";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";
import { BATCH_SOURCE_INCLUDE, createBatchForRequest } from "@/lib/production/production-batches";
import { checkAndNotifyLowStock, type StockDrop } from "@/lib/inventory/low-stock-notify";
export async function issueMaterials(idInput: string | number, body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        const id = positiveId(idInput);
        validateInput(body);
        const issuedBy = staff.username;
        const bypassScanCheck = Boolean(body.bypassScanCheck);
        const issuance = await tx.materialIssuances.findUnique({
            where: { IssuanceId: id },
            include: {
                MaterialIssuanceScans: true,
                ProductionRequests: {
                    include: {
                        ProductionReqLotReservations: {
                            where: { IsReleased: false },
                            include: {
                                InventoryLots: true,
                                Items: true,
                            },
                        },
                    },
                },
            },
        });
        if (!issuance) {
            return refuse("Material issuance not found.");
        }
        if (issuance.Status === "Issued") {
            return refuse("Materials have already been issued.");
        }
        const reservations = issuance.ProductionRequests.ProductionReqLotReservations;
        if (reservations.length === 0) {
            return refuse("No active lot reservations found for this request.");
        }
        // Verify all reservations have verified scans (unless bypass explicitly requested)
        if (!bypassScanCheck) {
            const verifiedLotIds = new Set(issuance.MaterialIssuanceScans.filter((s) => s.IsVerified).map((s) => s.LotId));
            const unscanned = reservations.filter((r) => !verifiedLotIds.has(r.LotId));
            if (unscanned.length > 0) {
                return refuse(`Cannot issue materials. ${unscanned.length} ingredient lot(s) have not been verified by QR scan yet.`);
            }
        }
        // Execute issuance transaction (batched/parallelized inside the same atomic transaction)
        const now = new Date();
        const lotDeductions = new Map<number, { qty: number; remaining: number; reserved: number; lotCode: string }>();
        const inventoryDeductions = new Map<string, { itemId: number; locationId: number; qty: number }>();

        for (const res of reservations) {
            const qtyToDeduct = Number(res.ReservedQuantity);
            const lot = res.InventoryLots;
            if (!["Available", "Active"].includes(lot.Status)) {
                return refuse(`Cannot issue lot '${lot.LotCode}' because its status is '${lot.Status}'.`);
            }
            if (lot.ExpiryDate && new Date(lot.ExpiryDate).getTime() <= now.getTime()) {
                return refuse(`Cannot issue lot '${lot.LotCode}' because it has expired.`);
            }
            const prevLot = lotDeductions.get(lot.LotId);
            const nextQty = (prevLot?.qty ?? 0) + qtyToDeduct;
            const remaining = Number(lot.QuantityRemaining || 0);
            const reserved = Number(lot.ReservedQuantity || 0);
            if (nextQty > remaining) {
                return refuse(`Insufficient stock remaining on lot '${lot.LotCode}' (need ${nextQty}, remaining ${remaining}).`);
            }
            if (nextQty > reserved) {
                return refuse(`Reserved quantity mismatch on lot '${lot.LotCode}' (need ${nextQty}, reserved ${reserved}).`);
            }
            lotDeductions.set(lot.LotId, { qty: nextQty, remaining, reserved, lotCode: lot.LotCode });
            if (lot.LocationId) {
                const key = `${res.ItemId}:${lot.LocationId}`;
                const prev = inventoryDeductions.get(key);
                if (prev) {
                    prev.qty += qtyToDeduct;
                } else {
                    inventoryDeductions.set(key, {
                        itemId: res.ItemId,
                        locationId: lot.LocationId,
                        qty: qtyToDeduct,
                    });
                }
            }
        }

        const preDeductionRows =
            inventoryDeductions.size > 0
                ? await tx.inventories.findMany({
                      where: {
                          OR: Array.from(inventoryDeductions.values()).map(({ itemId, locationId }) => ({
                              ItemId: itemId,
                              LocationId: locationId,
                          })),
                      },
                      select: { ItemId: true, LocationId: true, CurrentStock: true },
                  })
                : [];
        const preStockByKey = new Map(
            preDeductionRows.map((row) => [`${row.ItemId}:${row.LocationId}`, Number(row.CurrentStock || 0)]),
        );
        const stockDrops: StockDrop[] = [];
        for (const { itemId, locationId, qty } of inventoryDeductions.values()) {
            const previousStock = preStockByKey.get(`${itemId}:${locationId}`);
            if (previousStock !== undefined) {
                stockDrops.push({ itemId, locationId, previousStock, currentStock: previousStock - qty });
            }
        }

        const [prodReq, existingBatch] = await Promise.all([
            // Update ProductionRequests status and load batch source relations
            tx.productionRequests.update({
                where: { ProdReqId: issuance.ProdReqId },
                data: {
                    Status: "Materials Issued",
                    UpdatedAt: now,
                },
                include: BATCH_SOURCE_INCLUDE,
            }),
            // Check if a production batch already exists for this request
            tx.productionBatches.findFirst({
                where: { ProdReqId: issuance.ProdReqId, Status: { notIn: ["Cancelled", "Rejected"] } },
            }),
            // Update MaterialIssuances status
            tx.materialIssuances.update({
                where: { IssuanceId: id },
                data: {
                    Status: "Issued",
                    IssuedAt: now,
                    IssuedBy: issuedBy,
                },
            }),
            // 1. Decrement QuantityRemaining & ReservedQuantity on InventoryLots (and mark Depleted at 0)
            ...Array.from(lotDeductions.entries()).map(([lotId, info]) =>
                tx.inventoryLots.update({
                    where: { LotId: lotId },
                    data: {
                        QuantityRemaining: { decrement: info.qty },
                        ReservedQuantity: { decrement: info.qty },
                        ...(info.remaining - info.qty <= 0 ? { Status: "Depleted" } : {}),
                    },
                })
            ),
            // 2. Decrement CurrentStock on Inventories (never below 0)
            ...Array.from(inventoryDeductions.values()).map(({ itemId, locationId, qty }) =>
                tx.inventories.updateMany({
                    where: {
                        ItemId: itemId,
                        LocationId: locationId,
                        CurrentStock: { gte: qty },
                    },
                    data: {
                        CurrentStock: { decrement: qty },
                    },
                })
            ),
            // 3. Create StockLedgers rows
            ...reservations.map((res) => {
                const qtyToDeduct = Number(res.ReservedQuantity);
                const lot = res.InventoryLots;
                return tx.stockLedgers.create({
                    data: {
                        LotId: lot.LotId,
                        ItemId: res.ItemId,
                        LocationId: lot.LocationId,
                        MovementType: "PRODUCTION_ISSUE",
                        Quantity: -qtyToDeduct,
                        UomId: lot.UomId,
                        UnitCost: lot.UnitCost,
                        ReferenceType: "MaterialIssuance",
                        ReferenceId: issuance.IssuanceNumber,
                        UserId: issuedBy,
                        UserName: staff.name,
                        PostedAt: now,
                        Notes: `Issued for Production Request ${issuance.ProductionRequests.ReqNumber}`,
                    },
                });
            }),
            // 4. Mark all reservations as released in a single batched update
            tx.productionReqLotReservations.updateMany({
                where: { ReservationId: { in: reservations.map((r) => r.ReservationId) } },
                data: {
                    IsReleased: true,
                    ReleasedAt: now,
                },
            }),
        ]);

        // Put the batch in Production Tracking as "Not Started" (Head Cook confirms real start)
        // and fetch the updated issuance DTO in parallel.
        const [, fullUpdated] = await Promise.all([
            !existingBatch
                ? createBatchForRequest(tx, prodReq, { notes: `Created from Request ${issuance.ProductionRequests.ReqNumber}` })
                : Promise.resolve(null),
            tx.materialIssuances.findUnique({
                where: { IssuanceId: id },
                include: ISSUANCE_INCLUDE,
            }),
        ]);
        return { result: resourceResult({
                success: true,
                message: `Materials issued successfully for ${issuance.ProductionRequests.ReqNumber}. The batch is now in Production Tracking, waiting for the Head Cook to start it.`,
                data: mapMaterialIssuance(fullUpdated),
            }), audit: { module: "Production & Quality", action: "material.issued", target: { type: "material-issuance", id: id, name: String(id) }, description: `${staff.name} issued production materials (${String(id)})` }, after: stockDrops.length > 0 ? () => checkAndNotifyLowStock(stockDrops) : undefined };
    }, { module: "Production & Quality", action: "material.issued", target: { type: "operation", id: String(idInput), name: "issueMaterials" }, description: "Validation refused for issueMaterials", version: auditVersion([idInput, body]) });
}
