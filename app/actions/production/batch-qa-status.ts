"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { requireAnyModule } from "@/lib/portal/staff";
import { isAdminStaff, isQaStaff } from "@/lib/auth-roles";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { notifyBatchRequester } from "@/lib/production/notify";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";
export async function updateQaStatus(idInput: string | number, body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        if (!isQaStaff(staff) && !isAdminStaff(staff)) {
            return refuse("Only Quality Assurance or Admin staff can update batch QA status.");
        }
        const id = positiveId(idInput);
        validateInput(body);
        const batch = await tx.productionBatches.findUnique({ where: { BatchId: id }, include: { ProductionRequests: true } });
        if (!batch) {
            return refuse("Batch not found.");
        }
        if (
            batch.ProductionRequests?.RequestedBy &&
            batch.ProductionRequests.RequestedBy.trim().toLowerCase() === staff.username.trim().toLowerCase()
        ) {
            return refuse("You cannot perform QA review on your own production batch.");
        }
        const isApproved = body.isApproved === true;
        const newStatus = isApproved ? "Passed QA" : "Failed QA";
        const updated = await tx.productionBatches.update({
            where: { BatchId: id },
            data: {
                QualityStatus: isApproved ? "Passed" : "Failed",
                Status: newStatus,
                ...(body.rejectionReason && { RejectionReason: body.rejectionReason }),
            },
        });
        return { result: resourceResult({
                success: true,
                message: `QA status updated: ${newStatus}.`,
                data: { batchId: updated.BatchId, qualityStatus: updated.QualityStatus, status: updated.Status },
            }), audit: { module: "Production & Quality", action: isApproved ? "production_batch.qa_approved" : "production_batch.qa_rejected", subjectUsername: batch.ProductionRequests?.RequestedBy, target: { type: "production-batch", id, name: batch.BatchNumber }, description: `${staff.name} set batch ${batch.BatchNumber} QA status to ${newStatus}` }, after: () => notifyBatchRequester(batch, isApproved ? "approved" : "rejected") };
    }, { module: "Production & Quality", action: "record.updated", target: { type: "operation", id: String(idInput), name: "updateQaStatus" }, description: "Validation refused for updateQaStatus", version: auditVersion([idInput, body]) });
}
