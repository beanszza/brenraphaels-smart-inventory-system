"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import {
  BATCH_INCLUDE,
  IN_PRODUCTION,
  NOT_STARTED,
  PAUSED,
  formatActivityTag,
  formatPauseTag,
  mapBatch,
} from "@/lib/production/production-batches";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput } from "@/lib/production/mutate";

/** Temporarily pauses an active production batch and locks stage progression until resumed or undone. */
export async function pauseBatch(idInput: string | number, body: any = {}) {
  const staff = await requireAnyModule(PRODUCTION_MODULES);
  return mutate(
    staff,
    async (tx) => {
      const id = positiveId(idInput);
      validateInput(body);
      const reason = String(body.reason || "").trim();
      const notes = String(body.notes || "").trim();
      if (!reason) {
        return refuse("Please provide a reason for pausing production.");
      }

      const batch = await tx.productionBatches.findUnique({ where: { BatchId: id } });
      if (!batch) {
        return refuse("Batch not found.");
      }
      if (batch.Status === NOT_STARTED) {
        return refuse("Cannot pause a batch that has not started yet.");
      }
      if (batch.Status === PAUSED) {
        return refuse(`Batch ${batch.BatchNumber} is already paused.`);
      }
      if (batch.FgLotId || (batch.Status !== IN_PRODUCTION && batch.Status !== "In Progress")) {
        return refuse(`Cannot pause a batch with status "${batch.Status}".`);
      }

      const now = new Date();
      const pauseTag = formatPauseTag({
        pausedAt: now.toISOString(),
        pausedBy: staff.username,
        reason,
        notes,
      });
      const activityTag = formatActivityTag({
        timestamp: now.toISOString(),
        title: `Production paused: ${reason}${notes ? ` (${notes})` : ""}`,
        actor: staff.username,
      });
      const updatedNotes = [batch.Notes, pauseTag, activityTag].filter(Boolean).join("\n");

      const updated = await tx.productionBatches.update({
        where: { BatchId: id },
        data: {
          Status: PAUSED,
          Notes: updatedNotes,
        },
        include: BATCH_INCLUDE,
      });

      if (batch.ProdReqId) {
        await tx.productionRequests.update({
          where: { ProdReqId: batch.ProdReqId },
          data: { Status: PAUSED, UpdatedAt: now },
        });
      }

      return {
        result: resourceResult({
          success: true,
          message: `Production paused for batch ${updated.BatchNumber}.`,
          data: mapBatch(updated),
        }),
        audit: {
          module: "Production & Quality",
          action: "production_batch.stage_changed",
          target: { type: "production-batch", id, name: updated.BatchNumber || String(id) },
          description: `${staff.name} paused production batch (${updated.BatchNumber || String(id)}): ${reason}`,
        },
      };
    },
    {
      module: "Production & Quality",
      action: "production_batch.stage_changed",
      target: { type: "operation", id: String(idInput), name: "pauseBatch" },
      description: "Validation refused for pauseBatch",
      version: auditVersion([idInput, body]),
    }
  );
}
