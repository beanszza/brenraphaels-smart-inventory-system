"use server";
import { auditVersion } from "@/lib/audit";

import { BATCH_INCLUDE, NOT_STARTED, PAUSED, mapBatch } from "@/lib/production/production-batches";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId } from "@/lib/production/mutate";

/** Head Cook confirms the start of a batch that material issuance left "Not Started"; records the real start time. */
export async function startBatch(idInput: string | number) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        const id = positiveId(idInput);
        const batch = await tx.productionBatches.findUnique({ where: { BatchId: id } });
        if (!batch) {
            return refuse("Batch not found.");
        }
        if (batch.Status === PAUSED) {
            return refuse(`Batch ${batch.BatchNumber} is currently paused. Resume production instead.`);
        }
        if (batch.Status !== NOT_STARTED) {
            return refuse(`Batch ${batch.BatchNumber} has already been started.`);
        }
        const now = new Date();
        const updated = await tx.productionBatches.update({
            where: { BatchId: id },
            data: { Status: "In Production", StartedAt: now, ProductionDate: now, AssignedCook: staff.username },
            include: BATCH_INCLUDE,
        });
        if (batch.ProdReqId) {
            await tx.productionRequests.update({
                where: { ProdReqId: batch.ProdReqId },
                data: { Status: "In Production", UpdatedAt: now },
            });
        }
        return { result: resourceResult({
                success: true,
                message: `Production started for batch ${updated.BatchNumber}.`,
                data: mapBatch(updated),
            }), audit: { module: "Production & Quality", action: "production_batch.stage_changed", target: { type: "production-batch", id: id, name: updated.BatchNumber || String(id) }, description: `${staff.name} started production batch (${updated.BatchNumber || String(id)})` } };
    }, { module: "Production & Quality", action: "production_batch.stage_changed", target: { type: "operation", id: String(idInput), name: "startBatch" }, description: "Validation refused for startBatch", version: auditVersion([idInput]) });
}
