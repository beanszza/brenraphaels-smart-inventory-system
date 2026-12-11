"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import {
  BATCH_INCLUDE,
  IN_PRODUCTION,
  NOT_STARTED,
  PAUSED,
  formatActivityTag,
  hasLoggedStages,
  mapBatch,
} from "@/lib/production/production-batches";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";

/**
 * Reverts an accidentally started batch back to "Not Started" (clearing StartedAt and AssignedCook)
 * when no cooking stages or packaging output have been recorded yet.
 */
export async function undoStartBatch(idInput: string | number, body: any = {}) {
  const staff = await requireAnyModule(PRODUCTION_MODULES);
  return mutate(
    staff,
    async (tx) => {
      const id = positiveId(idInput);
      validateInput(body);
      const reason = String(body.reason || "").trim();

      const batch = await tx.productionBatches.findUnique({ where: { BatchId: id } });
      if (!batch) {
        return refuse("Batch not found.");
      }
      if (batch.Status === NOT_STARTED) {
        return refuse(`Batch ${batch.BatchNumber} has not been started yet.`);
      }
      if (batch.Status !== IN_PRODUCTION && batch.Status !== PAUSED && batch.Status !== "In Progress") {
        return refuse(`Cannot undo start for a batch with status "${batch.Status}".`);
      }
      if (hasLoggedStages(batch.Notes)) {
        return refuse("Cannot undo start because one or more cooking stages have already been completed. Pause or reject the batch instead.");
      }
      if (batch.FgLotId || Number(batch.ActualQuantity) > 0) {
        return refuse("Cannot undo start after packaging or output has been recorded.");
      }

      const now = new Date();
      const activityTag = formatActivityTag({
        timestamp: now.toISOString(),
        title: `Production start undone (reverted to Not Started)${reason ? `: ${reason}` : ""}`,
        actor: staff.username,
      });
      const updatedNotes = [batch.Notes, activityTag].filter(Boolean).join("\n");

      const updated = await tx.productionBatches.update({
        where: { BatchId: id },
        data: {
          Status: NOT_STARTED,
          StartedAt: null,
          AssignedCook: "",
          Stage: "Pre-Production",
          CurrentStage: "Pre-Production",
          Notes: updatedNotes,
        },
        include: BATCH_INCLUDE,
      });

      if (batch.ProdReqId) {
        await tx.productionRequests.update({
          where: { ProdReqId: batch.ProdReqId },
          data: { Status: "Materials Issued", UpdatedAt: now },
        });
      }

      return {
        result: resourceResult({
          success: true,
          message: `Production start undone. Batch ${updated.BatchNumber} is back to Not Started.`,
          data: mapBatch(updated),
        }),
        audit: {
          module: "Production & Quality",
          action: "production_batch.stage_changed",
          target: { type: "production-batch", id, name: updated.BatchNumber || String(id) },
          description: `${staff.name} undid production start for batch (${updated.BatchNumber || String(id)})${reason ? `: ${reason}` : ""}`,
        },
      };
    },
    {
      module: "Production & Quality",
      action: "production_batch.stage_changed",
      target: { type: "operation", id: String(idInput), name: "undoStartBatch" },
      description: "Validation refused for undoStartBatch",
      version: auditVersion([idInput, body]),
    }
  );
}
