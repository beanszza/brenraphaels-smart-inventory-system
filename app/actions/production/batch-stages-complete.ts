"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { NOT_STARTED, PAUSED } from "@/lib/production/production-batches";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";
import { decodeRecipeNotes } from "@/lib/resources-suppliers/recipe-stages";
const COOKING_STAGES = [
    "Steaming",
    "Peeling",
    "Grinding",
    "Mixing",
    "Cooking",
    "Cooling",
] as const;
export async function completeBatchStage(idInput: string | number, body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        const id = positiveId(idInput);
        validateInput(body);
        const stage = String(body.stage || "").trim();
        const endTime = String(body.endTime || "").trim();
        const endDate = String(body.endDate || "").trim();
        const notes = String(body.notes || "").trim();
        const completedBy = staff.username;
        if (!endTime) {
            return refuse("End time is required to complete this stage.");
        }
        const batch = await tx.productionBatches.findUnique({
            where: { BatchId: id },
            include: { Recipes: { select: { Notes: true } } },
        });
        if (!batch) {
            return refuse("Batch not found.");
        }
        if (batch.Status === NOT_STARTED) {
            return refuse("Start production first. This batch has not been started yet.");
        }
        if (batch.Status === PAUSED) {
            return refuse("Production is currently paused. Resume production before completing a stage.");
        }
        const recipeStages = decodeRecipeNotes((batch as any).Recipes?.Notes).stages;
        const activeStages: readonly string[] = recipeStages.length > 0 ? recipeStages : COOKING_STAGES;
        if (!stage || (!activeStages.includes(stage) && !COOKING_STAGES.includes(stage as any))) {
            return refuse(`Invalid stage. Must be one of: ${activeStages.join(", ")}`);
        }
        if (["Rejected", "Completed", "Stocked In", "Cancelled", "For QA", "For Stock-in"].includes(batch.Status)) {
            return refuse("Cannot advance a rejected batch.");
        }
        const stageIdx = activeStages.indexOf(stage);
        const nextStage = stageIdx >= 0 && stageIdx < activeStages.length - 1
            ? activeStages[stageIdx + 1]
            : "Packaging";
        const fullEnd = endDate ? `${endDate} ${endTime}` : endTime;
        const logEntry = `[STAGE:${stage}|END:${fullEnd}|BY:${completedBy}${notes ? `|NOTES:${notes}` : ""}]`;
        const updatedNotes = batch.Notes ? `${batch.Notes}\n${logEntry}` : logEntry;
        const updated = await tx.productionBatches.update({
            where: { BatchId: id },
            data: {
                CurrentStage: nextStage,
                Stage: nextStage,
                Notes: updatedNotes,
            },
        });
        return { result: resourceResult({
                success: true,
                message: `Stage ${stage} completed successfully! Next stage: ${nextStage}`,
                data: {
                    batchId: updated.BatchId,
                    currentStage: updated.CurrentStage,
                    stage: updated.Stage,
                    notes: updated.Notes,
                },
            }), audit: { module: "Production & Quality", action: "production_batch.stage_changed", target: { type: "production-batch", id: id, name: String(id) }, description: `${staff.name} completed production batch stage (${String(id)})` } };
    }, { module: "Production & Quality", action: "production_batch.stage_changed", target: { type: "operation", id: String(idInput), name: "completeBatchStage" }, description: "Validation refused for completeBatchStage", version: auditVersion([idInput, body]) });
}
