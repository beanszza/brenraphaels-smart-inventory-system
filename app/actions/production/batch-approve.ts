"use server";
import { auditVersion } from "@/lib/audit";

import { requireAnyModule } from "@/lib/portal/staff";
import { isAdminStaff, isImsManager } from "@/lib/auth-roles";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId } from "@/lib/production/mutate";
import { notifyBatchRequester } from "@/lib/production/notify";
export async function approveBatch(idInput: string | number) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        if (!isAdminStaff(staff) && !isImsManager(staff)) {
            return refuse("Only Admin or IMS Manager can approve a production batch.");
        }
        const id = positiveId(idInput);
        const batch = await tx.productionBatches.findUnique({ where: { BatchId: id }, include: { ProductionRequests: true } });
        if (!batch) {
            return refuse("Batch not found.");
        }
        if (
            batch.ProductionRequests?.RequestedBy &&
            batch.ProductionRequests.RequestedBy.trim().toLowerCase() === staff.username.trim().toLowerCase()
        ) {
            return refuse("You cannot approve your own production batch.");
        }
        if (batch.Status !== "Pending Approval") {
            return refuse(`Batch cannot be approved from status "${batch.Status}".`);
        }
        const updated = await tx.productionBatches.update({
            where: { BatchId: id },
            data: { Status: "Approved" },
        });
        return { result: resourceResult({ success: true, message: "Production batch approved.", data: { batchId: updated.BatchId, status: updated.Status } }), audit: { module: "Production & Quality", action: "production_batch.stage_changed", subjectUsername: batch.ProductionRequests?.RequestedBy, target: { type: "production-batch", id: id, name: String(id) }, description: `${staff.name} approved production batch (${String(id)})` }, after: () => notifyBatchRequester(batch, "approved") };
    }, { module: "Production & Quality", action: "record.updated", target: { type: "operation", id: String(idInput), name: "approveBatch" }, description: "Validation refused for approveBatch", version: auditVersion([idInput]) });
}
