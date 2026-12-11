"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { NOT_STARTED, PAUSED } from "@/lib/production/production-batches";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { isFileId } from "@/lib/files";
import { notifyApprovalRequested } from "@/lib/production/notify";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";
import { getLotItemAbbreviation } from "@/lib/inventory/lot-code";
import { resolveFinishedGoodsLocation } from "@/lib/production/fg-location";
export async function packageBatch(idInput: string | number, body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        const id = positiveId(idInput);
        validateInput(body);
        const packageDate = body.packageDate ? new Date(body.packageDate) : new Date();
        const expiryDate = body.expiryDate ? new Date(body.expiryDate) : null;
        const packedBy = staff.username;
        const proofImageUrl = String(body.proofImageUrl || "").trim();
        const finalQuantity = Number(body.finalQuantity);
        const rawRetention = body.retentionQuantity;
        const retentionQuantity =
            rawRetention === undefined || rawRetention === null || rawRetention === ""
                ? 0
                : Number(rawRetention);
        const notes = String(body.notes || "").trim();
        // Input Validations
        if (!proofImageUrl) {
            return refuse("Proof of packaging (photo attachment) is required.");
        }
        if (isNaN(finalQuantity) || finalQuantity <= 0) {
            return refuse("A valid final packed quantity greater than zero is required.");
        }
        if (!Number.isFinite(retentionQuantity) || retentionQuantity < 0) {
            return refuse("Retention quantity must be 0 or greater.");
        }
        if (!Number.isInteger(retentionQuantity)) {
            return refuse("Retention quantity must be a whole number.");
        }
        if (retentionQuantity > finalQuantity) {
            return refuse("Retention quantity cannot exceed the final packed quantity.");
        }
        if (!expiryDate) {
            return refuse("Product expiry date is required.");
        }
        const batch = await tx.productionBatches.findUnique({
            where: { BatchId: id },
            include: {
                FinishedProducts: {
                    include: { Items: true },
                },
                ProductionRequests: true,
            },
        });
        if (!batch) {
            return refuse("Batch not found.");
        }
        if (batch.Status === NOT_STARTED) {
            return refuse("Start production first. This batch has not been started yet.");
        }
        if (batch.Status === PAUSED) {
            return refuse("Production is currently paused. Resume production before packaging.");
        }
        // Photos live in file storage only, so the batch must already hold this confirmed file id.
        const isValidImageRef = isFileId(proofImageUrl);
        if (!isValidImageRef || proofImageUrl !== batch.ImageUrl)
            refuse("Upload and confirm a packaging photo for this batch first.");
        if (batch.FgLotId || ["For QA", "For Stock-in", "Stocked In", "Completed", "Cancelled"].includes(batch.Status))
            refuse("This batch has already been packaged or closed.");
        if (batch.Status === "Rejected") {
            return refuse("Cannot package a rejected batch.");
        }
        // Auto-generate Finished Goods Lot Number: [ITEM]-[YYMMDD]-[DAILY_SEQ]
        // Example: Ube Jam Havanero -> UJH-261112-01
        const productName = batch.FinishedProducts?.Items?.ItemName || "PROD";
        const itemAbbrev = getLotItemAbbreviation(productName);
        const now = new Date();
        const year = now.getFullYear();
        const yy = String(year).slice(-2);
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const dd = String(now.getDate()).padStart(2, "0");
        const yymmdd = `${yy}${mm}${dd}`;
        const seqDocType = `LOT_${itemAbbrev}_${yymmdd}`;
        const seq = await tx.documentSequences.upsert({
            where: { DocType_Year: { DocType: seqDocType, Year: year } },
            update: { LastNumber: { increment: 1 } },
            create: { DocType: seqDocType, Year: year, LastNumber: 1 },
        });
        const fgLotCode = `${itemAbbrev}-${yymmdd}-${String(seq.LastNumber).padStart(2, "0")}`;
        const reqQty = Number(batch.ProductionRequests?.Quantity || batch.EstimatedQuantity);
        const yieldPercentage = reqQty > 0 ? (finalQuantity / reqQty) * 100 : 100;
        const shortfallQuantity = reqQty > finalQuantity ? Number((reqQty - finalQuantity).toFixed(3)) : 0;
        const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "");
        // Get location for Finished Goods lot creation (prefers IMS_SHOP_WAREHOUSE_ID for CREOMS sync)
        const defaultLocation = await resolveFinishedGoodsLocation(tx);
        const locationId = defaultLocation?.LocationId || 1;
        const result = await (async () => {
            // 1. Create or register InventoryLot for the Finished Goods Lot
            const fgLot = await tx.inventoryLots.create({
                data: {
                    LotCode: fgLotCode,
                    ItemId: batch.FinishedProducts?.ItemId || batch.ProductId,
                    LocationId: locationId,
                    SourceType: "Production",
                    ProductionOrderId: batch.BatchId,
                    ReceivedDate: now,
                    ManufactureDate: packageDate,
                    ExpiryDate: expiryDate,
                    IsExpiryEstimated: false,
                    QuantityReceived: finalQuantity,
                    QuantityRemaining: 0, // Unreleased until passed QA & Committed to inventory!
                    ReservedQuantity: 0,
                    UomId: batch.FinishedProducts?.Items?.UomId || 1,
                    UnitCost: batch.UnitCost || 0,
                    Status: "Pending QA",
                    HoldReason: "Pending Quality Assurance Clearance",
                    IsOpeningBalance: false,
                },
            });
            // 1b. Automatically create a Production Loss Report if packed quantity is less than proposed/requested quantity
            let lossReportNumber: string | null = null;
            if (shortfallQuantity > 0) {
                const lossSeq = await tx.documentSequences.upsert({
                    where: { DocType_Year: { DocType: "LossReport_Packaging", Year: year } },
                    update: { LastNumber: { increment: 1 } },
                    create: { DocType: "LossReport_Packaging", Year: year, LastNumber: 1 },
                });
                lossReportNumber = `LR-PKG-${dateStr}-${String(lossSeq.LastNumber).padStart(4, "0")}`;
                await tx.lossReports.create({
                    data: {
                        LossReportNumber: lossReportNumber,
                        LotId: fgLot.LotId,
                        ItemId: batch.FinishedProducts?.ItemId || batch.ProductId,
                        UomId: batch.FinishedProducts?.Items?.UomId || 1,
                        LostQuantity: shortfallQuantity,
                        Reason: `Packaging Yield Shortfall (${batch.BatchNumber}): Packed ${finalQuantity} of ${reqQty} proposed units`,
                        Notes: `Batch: ${batch.BatchNumber}. Lot: ${fgLotCode}. PR: ${batch.ProductionRequests?.ReqNumber || "N/A"}. Packer: ${staff.name || packedBy}. Proposed: ${reqQty}, Actual Packed: ${finalQuantity}.${notes ? ` Notes: ${notes}` : ""}`,
                        LossCategory: "Packaging Shortfall",
                        IncidentDate: packageDate,
                        DiscoveredBy: staff.name || packedBy,
                        AuthorisedBy: staff.username,
                        CreatedBy: staff.username,
                        CreatedAt: now,
                        IsAcknowledged: false,
                    },
                });
            }
            const retentionTag = retentionQuantity > 0 ? ` (${retentionQuantity.toLocaleString()} for retention)` : "";
            const shortfallTag = lossReportNumber ? ` | Loss Report: ${lossReportNumber} (${shortfallQuantity.toLocaleString()} short)` : "";
            const activityLog = `[ACTIVITY:${now.toISOString()}|TITLE:Production finished: packed ${finalQuantity.toLocaleString()} of ${reqQty.toLocaleString()} jars${retentionTag}, sent to QA${shortfallTag}|ACTOR:${packedBy}]`;
            const updatedNotes = [batch.Notes, activityLog, notes ? `[Packaging] ${notes}` : ""].filter(Boolean).join("\n");
            // 2. Update Production Batch
            const updatedBatch = await tx.productionBatches.update({
                where: { BatchId: id },
                data: {
                    PackagedAt: packageDate,
                    PackagedBy: packedBy,
                    ExpiryDate: expiryDate,
                    FinalQuantity: finalQuantity,
                    ActualQuantity: finalQuantity,
                    RetentionQuantity: retentionQuantity,
                    YieldPercentage: yieldPercentage,
                    ImageUrl: proofImageUrl,
                    FgLotId: fgLot.LotId,
                    CurrentStage: "For QA",
                    Stage: "Packaging",
                    Status: "For QA",
                    Notes: updatedNotes,
                },
            });
            // 3. Update linked Production Request status
            if (batch.ProdReqId) {
                await tx.productionRequests.update({
                    where: { ProdReqId: batch.ProdReqId },
                    data: {
                        Status: "For QA",
                        UpdatedAt: now,
                    },
                });
            }
            return { updatedBatch, fgLot, lossReportNumber };
        })();
        return { result: resourceResult({
                success: true,
                message: result.lossReportNumber
                    ? `Packaging completed! Finished Goods Lot ${fgLotCode} registered and sent to QA. Loss Report ${result.lossReportNumber} automatically created for ${shortfallQuantity} unfulfilled units.`
                    : `Packaging completed! Finished Goods Lot ${fgLotCode} registered and sent to QA.`,
                data: {
                    batchId: result.updatedBatch.BatchId,
                    fgLotCode: fgLotCode,
                    fgLotId: result.fgLot.LotId,
                    status: result.updatedBatch.Status,
                    yieldPercentage: result.updatedBatch.YieldPercentage,
                    finalQuantity: result.updatedBatch.FinalQuantity,
                    retentionQuantity: Number(result.updatedBatch.RetentionQuantity ?? 0),
                    shortfallQuantity,
                    lossReportNumber: result.lossReportNumber,
                },
            }), audit: { module: "Production & Quality", action: "production_batch.stage_changed", target: { type: "production-batch", id, name: batch.BatchNumber }, description: `${staff.name} packaged batch ${batch.BatchNumber} for QA` }, after: () => notifyApprovalRequested(staff, batch.BatchNumber) };
    }, { module: "Production & Quality", action: "production_batch.stage_changed", target: { type: "operation", id: String(idInput), name: "packageBatch" }, description: "Validation refused for packageBatch", version: auditVersion([idInput, body]) });
}
