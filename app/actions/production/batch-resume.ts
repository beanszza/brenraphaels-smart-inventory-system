"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import {
  BATCH_INCLUDE,
  IN_PRODUCTION,
  PAUSED,
  formatActivityTag,
  mapBatch,
} from "@/lib/production/production-batches";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";

/** Resumes a paused production batch back to In Production. */
export async function resumeBatch(idInput: string | number, body: any = {}) {
  const staff = await requireAnyModule(PRODUCTION_MODULES);
  return mutate(
    staff,
    async (tx) => {
      const id = positiveId(idInput);
      validateInput(body);
      const notes = String(body.notes || "").trim();

      const batch = await tx.productionBatches.findUnique({ where: { BatchId: id } });
      if (!batch) {
        return refuse("Batch not found.");
      }
      if (batch.Status !== PAUSED) {
        return refuse(`Only paused batches can be resumed (current status: "${batch.Status}").`);
      }

      const now = new Date();
      const activityTag = formatActivityTag({
        timestamp: now.toISOString(),
        title: `Production resumed${notes ? `: ${notes}` : ""}`,
        actor: staff.username,
      });
      const updatedNotes = [batch.Notes, activityTag].filter(Boolean).join("\n");

      const updated = await tx.productionBatches.update({
        where: { BatchId: id },
        data: {
          Status: IN_PRODUCTION,
          Notes: updatedNotes,
        },
        include: BATCH_INCLUDE,
      });

      if (batch.ProdReqId) {
        await tx.productionRequests.update({
          where: { ProdReqId: batch.ProdReqId },
          data: { Status: IN_PRODUCTION, UpdatedAt: now },
        });
      }

      return {
        result: resourceResult({
          success: true,
          message: `Production resumed for batch ${updated.BatchNumber}.`,
          data: mapBatch(updated),
        }),
        audit: {
          module: "Production & Quality",
          action: "production_batch.stage_changed",
          target: { type: "production-batch", id, name: updated.BatchNumber || String(id) },
          description: `${staff.name} resumed production batch (${updated.BatchNumber || String(id)})`,
        },
      };
    },
    {
      module: "Production & Quality",
      action: "production_batch.stage_changed",
      target: { type: "operation", id: String(idInput), name: "resumeBatch" },
      description: "Validation refused for resumeBatch",
      version: auditVersion([idInput, body]),
    }
  );
}
