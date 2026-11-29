"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { prisma } from "@/lib/prisma";
import { mapBatch, BATCH_INCLUDE, BATCH_SOURCE_INCLUDE, NOT_STARTED, createBatchForRequest } from "@/lib/production/production-batches";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, validateInput } from "@/lib/production/mutate";
export async function listBatches(query = "") {
    await requireAnyModule(PRODUCTION_MODULES);
    return read(async () => {
        const searchParams = new URLSearchParams(query);
        const status = searchParams.get("status") || "All";
        const stage = searchParams.get("stage") || "All";
        const search = searchParams.get("search")?.trim().toLowerCase() || "";
        const where: any = {};
        if (status !== "All")
            where.Status = status;
        if (stage !== "All")
            where.CurrentStage = stage;
        if (search) {
            where.OR = [
                { BatchNumber: { contains: search, mode: "insensitive" } },
                { AssignedCook: { contains: search, mode: "insensitive" } },
                { FinishedProducts: { Items: { ItemName: { contains: search, mode: "insensitive" } } } },
                { Recipes: { RecipeName: { contains: search, mode: "insensitive" } } },
            ];
        }
        const batches = await prisma.productionBatches.findMany({
            where,
            include: BATCH_INCLUDE,
            orderBy: { BatchId: "desc" },
        });
        return resourceResult({
            success: true,
            data: batches.map(mapBatch),
        });
    });
}
export async function createBatch(body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        validateInput(body);
        const prodReqId = Number(body.prodReqId);
        if (!prodReqId) {
            return refuse("Production Request ID (prodReqId) is required to start a batch.");
        }
        const prodReq = await tx.productionRequests.findUnique({
            where: { ProdReqId: prodReqId },
            include: BATCH_SOURCE_INCLUDE,
        });
        if (!prodReq) {
            return refuse("Production request not found.");
        }
        if (prodReq.Status !== "Materials Issued") {
            return refuse(`Only requests with 'Materials Issued' status can be started. Current status: ${prodReq.Status}`);
        }
        const now = new Date();
        // Since material issuance creates the batch, start that one instead of making a duplicate.
        const waiting = await tx.productionBatches.findFirst({
            where: { ProdReqId: prodReq.ProdReqId, Status: NOT_STARTED },
        });
        const createdBatch = waiting
            ? await tx.productionBatches.update({
                where: { BatchId: waiting.BatchId },
                data: { Status: "In Production", StartedAt: now, ProductionDate: now, AssignedCook: staff.username },
                include: BATCH_INCLUDE,
            })
            : await createBatchForRequest(tx, prodReq, { startedBy: staff.username, notes: body.notes });
        await tx.productionRequests.update({
            where: { ProdReqId: prodReq.ProdReqId },
            data: {
                Status: "In Production",
                UpdatedAt: now,
            },
        });
        return { result: resourceResult({
                success: true,
                message: `Production Batch ${createdBatch.BatchNumber} created and started.`,
                data: mapBatch(createdBatch),
            }), audit: { module: "Production & Quality", action: "record.created", target: { type: "production-batch", id: createdBatch.BatchId, name: createdBatch.BatchNumber }, description: `${staff.name} created production batch (${createdBatch.BatchNumber})` } };
    }, { module: "Production & Quality", action: "record.updated", target: { type: "operation", id: "createBatch", name: "createBatch" }, description: "Validation refused for createBatch", version: auditVersion([body]) });
}
